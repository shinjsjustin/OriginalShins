const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const jwt = require('jsonwebtoken');

// Set before the app loads so dotenv, which never overrides, leaves it alone.
process.env.JWT_SECRET = 'app-test-secret';

const listen = test.mock.method(express.application, 'listen');
const app = require('../app');
const listenCallsOnLoad = listen.mock.callCount();
listen.mock.restore();

const db = require('../db/db');

const USER_ID = 7;
const MAX_BYTES = 65535;
const TOKEN = jwt.sign({ email: 'a@b.test', id: USER_ID, access: 1 }, process.env.JWT_SECRET);

// The rows the routes read back after a write.
const MAIN_ROW_SELECT = /^\s*SELECT (id, title, body|i\.id, i\.book_id|t\.id, t\.book_id)/;

const fakeQuery = async (sql) => {
    if (/COALESCE\(MAX/.test(sql)) return [[{ next_order: 0 }]];
    if (/^\s*INSERT/.test(sql)) return [{ insertId: 1 }];
    if (/^\s*UPDATE/.test(sql)) return [{ affectedRows: 1 }];
    if (MAIN_ROW_SELECT.test(sql)) return [[{ id: 1, book_id: 1, note_count: 0, idea_count: 0 }]];
    return [[]];
};

async function withApp(fn) {
    const execute = test.mock.method(db, 'execute', fakeQuery);
    const getConnection = test.mock.method(db, 'getConnection', async () => ({
        execute,
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
    }));
    const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    const send = (method, path, body) => fetch(`http://127.0.0.1:${server.address().port}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
        body: JSON.stringify(body),
    });
    try {
        return await fn(send, { execute, getConnection });
    } finally {
        await new Promise((resolve) => server.close(resolve));
        execute.mock.restore();
        getConnection.mock.restore();
    }
}

// The parameters of the one write whose SQL matches.
const writtenTo = (execute, pattern) => {
    const writes = execute.mock.calls.filter((c) => pattern.test(c.arguments[0]));
    assert.strictEqual(writes.length, 1);
    return writes[0].arguments[1];
};

const TIERS = [
    {
        name: 'note', field: 'body', path: '/api/notes', extra: {},
        insert: /INSERT INTO notes/, insertAt: 2, update: /UPDATE notes/,
    },
    {
        name: 'idea', field: 'body', path: '/api/ideas', extra: { bookId: 1 },
        insert: /INSERT INTO ideas/, insertAt: 3, update: /UPDATE ideas/,
    },
    {
        name: 'topic', field: 'description', path: '/api/topics', extra: { name: 'Faith', bookId: 1 },
        insert: /INSERT INTO topics/, insertAt: 4, update: /UPDATE topics/,
    },
];

// 'é' and 'א' are two utf8 bytes each.
const OVER_CAP = {
    'accented text': 'é'.repeat(32768),
    'Hebrew text': 'א'.repeat(32768),
    'ascii text': 'a'.repeat(MAX_BYTES + 1),
};

// Newlines, quotes and control characters grow when JSON escapes them.
const AT_CAP = {
    'multi-byte text': 'é'.repeat(32767) + 'a',
    'newlines and quotes': '\n"'.repeat(32767) + '\n',
    'control characters': '\u0001'.repeat(MAX_BYTES),
};

test('requiring the app does not start listening', () => {
    assert.strictEqual(listenCallsOnLoad, 0);
});

for (const tier of TIERS) {
    const error = `${tier.field} must be ${MAX_BYTES} characters or fewer`;

    for (const [label, text] of Object.entries(OVER_CAP)) {
        test(`creating a ${tier.name} with over-cap ${label} answers 400 and writes nothing`, async () => {
            await withApp(async (send, { execute, getConnection }) => {
                const res = await send('POST', tier.path, { ...tier.extra, [tier.field]: text });

                assert.strictEqual(res.status, 400);
                assert.deepStrictEqual(await res.json(), { error });
                assert.strictEqual(execute.mock.callCount(), 0);
                assert.strictEqual(getConnection.mock.callCount(), 0);
            });
        });

        test(`updating a ${tier.name} with over-cap ${label} answers 400 and writes nothing`, async () => {
            await withApp(async (send, { execute }) => {
                const res = await send('PATCH', `${tier.path}/1`, { [tier.field]: text });

                assert.strictEqual(res.status, 400);
                assert.deepStrictEqual(await res.json(), { error });
                assert.strictEqual(execute.mock.callCount(), 0);
            });
        });
    }

    for (const [label, text] of Object.entries(AT_CAP)) {
        test(`creating a ${tier.name} with at-cap ${label} stores it whole`, async () => {
            await withApp(async (send, { execute }) => {
                const res = await send('POST', tier.path, { ...tier.extra, [tier.field]: text });

                assert.strictEqual(res.status, 201);
                assert.strictEqual(writtenTo(execute, tier.insert)[tier.insertAt], text);
            });
        });

        test(`updating a ${tier.name} with at-cap ${label} stores it whole`, async () => {
            await withApp(async (send, { execute }) => {
                const res = await send('PATCH', `${tier.path}/1`, { [tier.field]: text });

                assert.strictEqual(res.status, 200);
                assert.strictEqual(writtenTo(execute, tier.update)[0], text);
            });
        });
    }
}

test('a topic name is still limited by characters, not bytes', async () => {
    await withApp(async (send, { execute }) => {
        const name = 'é'.repeat(255);
        const res = await send('PATCH', '/api/topics/1', { name });

        assert.strictEqual(res.status, 200);
        assert.strictEqual(writtenTo(execute, /UPDATE topics/)[0], name);
    });
});
