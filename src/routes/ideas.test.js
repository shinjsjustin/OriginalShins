const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const db = require('../db/db');
const router = require('./ideas');

const USER_ID = 7;
const IDEA_ID = 5;
// Topic id -> owner and book. The idea itself is the caller's, in book 1.
const TOPICS = {
    1: { userId: USER_ID, bookId: 1 },
    2: { userId: USER_ID, bookId: 1 },
    3: { userId: USER_ID, bookId: 2 },
    4: { userId: 99, bookId: 2 },
};
const IDEA_BOOK_ID = 1;
const WRITE = /^\s*(INSERT|UPDATE|DELETE)/;

const fakeExecute = async (sql, params) => {
    if (/AS mismatched/.test(sql)) {
        const [, userId, ...topicIds] = params.slice(0, -1);
        const mismatched = topicIds.filter((id) => TOPICS[id]?.userId === userId
            && TOPICS[id].bookId !== IDEA_BOOK_ID).length;
        return [[{ mismatched }]];
    }
    if (/SELECT id FROM ideas/.test(sql)) return [[{ id: IDEA_ID }]];
    if (/SELECT id FROM topics/.test(sql)) {
        const [id, userId] = params;
        return [TOPICS[id]?.userId === userId ? [{ id }] : []];
    }
    return [[]];
};

// Sends one move to the real router over a stubbed connection.
async function move(body) {
    const calls = [];
    const log = (name) => async () => { calls.push(name); };
    const getConnection = test.mock.method(db, 'getConnection', async () => ({
        execute: async (sql, params) => {
            calls.push(sql);
            return fakeExecute(sql, params);
        },
        beginTransaction: log('begin'),
        commit: log('commit'),
        rollback: log('rollback'),
        release: () => {},
    }));
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => { req.user = { id: USER_ID }; next(); });
    app.use('/api/ideas', router);
    const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    try {
        const res = await fetch(`http://127.0.0.1:${server.address().port}/api/ideas/${IDEA_ID}/topic`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        return {
            status: res.status,
            body: await res.json(),
            calls,
            writes: calls.filter((sql) => WRITE.test(sql)),
        };
    } finally {
        await new Promise((resolve) => server.close(resolve));
        getConnection.mock.restore();
    }
}

test('moving an idea into a topic of another book answers 422 and writes nothing', async () => {
    const res = await move({ fromTopicId: 1, toTopicId: 3 });

    assert.strictEqual(res.status, 422);
    assert.deepStrictEqual(res.body, {
        error: 'A topic and an idea can only be linked when they are in the same book.',
    });
    assert.deepStrictEqual(res.writes, []);
    assert.strictEqual(res.calls[0], 'begin');
});

test('moving an idea within one book files it under the destination', async () => {
    const res = await move({ fromTopicId: 1, toTopicId: 2 });

    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.body, { filed: true, position: 0 });
    assert.ok(res.writes.some((sql) => /INSERT INTO idea_topics/.test(sql)));
});

test('moving an idea to no topic unfiles it', async () => {
    const res = await move({ fromTopicId: 1, toTopicId: null });

    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.body, { filed: false, position: null });
    assert.ok(res.writes.some((sql) => /DELETE FROM idea_topics/.test(sql)));
});

test('moving an idea into another user\'s topic answers 404 and writes nothing', async () => {
    const res = await move({ fromTopicId: 1, toTopicId: 4 });

    assert.strictEqual(res.status, 404);
    assert.deepStrictEqual(res.body, { error: 'Topic not found' });
    assert.deepStrictEqual(res.writes, []);
});
