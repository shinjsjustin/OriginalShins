const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const db = require('../db/db');
const notesRouter = require('./notes');

const USER_ID = 7;
const NOTE_ID = 3;
// Every write in a test lands inside this one second, as TIMESTAMP sees it.
const NOW = new Date('2026-03-05T12:00:00Z');
const STALE_MESSAGE = 'This note changed on another device. Copy your text, reload the note, then add it back.';

// Applies an UPDATE the way MySQL would: an explicit updated_at assignment wins,
// otherwise ON UPDATE CURRENT_TIMESTAMP stamps the current second.
const applyUpdate = (row, sql, params) => {
    const fields = [...sql.matchAll(/(\w+) = \?(?=.*WHERE)/g)].map(match => match[1]);
    const changes = Object.fromEntries(fields.map((field, i) => [field, params[i]]));
    const isBumped = sql.includes('updated_at = GREATEST(CURRENT_TIMESTAMP, updated_at + INTERVAL 1 SECOND)');
    const stamp = isBumped
        ? new Date(Math.max(NOW.getTime(), row.updated_at.getTime() + 1000))
        : NOW;
    return { ...row, ...changes, updated_at: stamp };
};

// Runs fn against the real router, backed by a one-note stateful fake database.
async function withApp(t, fn) {
    let row = {
        id: NOTE_ID, user_id: USER_ID, title: 'Title', body: 'Body',
        sort_order: 0, created_at: NOW, updated_at: NOW,
    };
    const updates = [];
    const execute = async (sql, params) => {
        if (/^\s*UPDATE notes/.test(sql)) {
            const [noteId, userId] = params.slice(-2);
            if (noteId !== row.id || userId !== row.user_id) return [{ affectedRows: 0 }];
            updates.push(sql);
            row = applyUpdate(row, sql, params);
            return [{ affectedRows: 1 }];
        }
        if (/FROM notes WHERE id = \? AND user_id = \?/.test(sql)) {
            const [noteId, userId] = params;
            return [noteId === row.id && userId === row.user_id ? [row] : []];
        }
        return [[]];
    };
    t.mock.method(db, 'execute', execute);
    t.mock.method(db, 'getConnection', async () => ({
        execute,
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
    }));

    const app = express();
    app.use(express.json());
    app.use((req, res, next) => { req.user = { id: Number(req.get('x-user') ?? USER_ID) }; next(); });
    app.use('/api/notes', notesRouter);
    const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    const patch = async (body, { id = NOTE_ID, userId = USER_ID } = {}) => {
        const res = await fetch(`http://127.0.0.1:${server.address().port}/api/notes/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', 'x-user': String(userId) },
            body: JSON.stringify(body),
        });
        return { status: res.status, json: await res.json() };
    };
    try {
        await fn({ patch, updates, row: () => row });
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
}

test('PATCH saves the body Analyze sends', async (t) => {
    await withApp(t, async ({ patch, row }) => {
        const res = await patch({ title: 'Typed title', body: 'Typed body.', updatedAt: NOW.toISOString() });

        assert.strictEqual(res.status, 200);
        assert.strictEqual(res.json.note.title, 'Typed title');
        assert.strictEqual(row().body, 'Typed body.');
    });
});

test('PATCH saves the changed-fields body Thoughts sends', async (t) => {
    await withApp(t, async ({ patch, row }) => {
        const res = await patch({ body: 'Typed body.', updatedAt: NOW.toISOString() });

        assert.strictEqual(res.status, 200);
        assert.strictEqual(row().body, 'Typed body.');
        assert.strictEqual(row().title, 'Title');
    });
});

test('PATCH with a stale updatedAt answers 409 and writes nothing', async (t) => {
    await withApp(t, async ({ patch, updates }) => {
        const res = await patch({ body: 'late', updatedAt: '2026-03-05T11:00:00.000Z' });

        assert.strictEqual(res.status, 409);
        assert.deepStrictEqual(res.json, { error: STALE_MESSAGE });
        assert.strictEqual(updates.length, 0);
    });
});

test('two PATCHes with the same updatedAt in one second save once', async (t) => {
    await withApp(t, async ({ patch, row }) => {
        const updatedAt = NOW.toISOString();

        const first = await patch({ body: 'first', updatedAt });
        const second = await patch({ body: 'second', updatedAt });

        assert.strictEqual(first.status, 200);
        assert.strictEqual(second.status, 409);
        assert.strictEqual(row().body, 'first');
    });
});

test('each save answers with the new updatedAt, which the next save can use', async (t) => {
    await withApp(t, async ({ patch }) => {
        const first = await patch({ body: 'one', updatedAt: NOW.toISOString() });
        const second = await patch({ body: 'two', updatedAt: first.json.note.updatedAt });

        assert.strictEqual(first.json.note.updatedAt, '2026-03-05T12:00:01.000Z');
        assert.strictEqual(second.status, 200);
        assert.strictEqual(second.json.note.body, 'two');
        assert.strictEqual(second.json.note.updatedAt, '2026-03-05T12:00:02.000Z');
    });
});

test('PATCH without updatedAt saves and still moves the stamp', async (t) => {
    await withApp(t, async ({ patch }) => {
        const res = await patch({ title: 'New' });

        assert.strictEqual(res.status, 200);
        assert.strictEqual(res.json.note.title, 'New');
        assert.strictEqual(res.json.note.updatedAt, '2026-03-05T12:00:01.000Z');
    });
});

test('PATCH answers 400 for a malformed or lone updatedAt', async (t) => {
    await withApp(t, async ({ patch, updates }) => {
        const malformed = await patch({ body: 'b', updatedAt: 'yesterday' });
        const alone = await patch({ updatedAt: NOW.toISOString() });

        assert.strictEqual(malformed.status, 400);
        assert.strictEqual(alone.status, 400);
        assert.strictEqual(updates.length, 0);
    });
});

test('PATCH answers 404 for a missing note or another user\'s note', async (t) => {
    await withApp(t, async ({ patch, updates }) => {
        const body = { body: 'b', updatedAt: NOW.toISOString() };

        const missing = await patch(body, { id: 99 });
        const foreign = await patch(body, { userId: 8 });

        assert.strictEqual(missing.status, 404);
        assert.strictEqual(foreign.status, 404);
        assert.strictEqual(updates.length, 0);
    });
});
