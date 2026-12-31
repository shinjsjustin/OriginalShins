const test = require('node:test');
const assert = require('node:assert');
const db = require('../db/db');
const { NOTE_MISSING, NOTE_STALE, updateNote } = require('./notes');

const STAMP = new Date('2026-03-05T12:00:00Z');

// Stubs the pool with one connection whose locking read answers `rows`.
function fakeConnection(t, rows) {
    const calls = [];
    const events = [];
    // Nothing may bypass the transaction's connection.
    t.mock.method(db, 'execute', async () => [{ affectedRows: 1 }]);
    t.mock.method(db, 'getConnection',async () => ({
        beginTransaction: async () => events.push('begin'),
        commit: async () => events.push('commit'),
        rollback: async () => events.push('rollback'),
        release: () => events.push('release'),
        execute: async (sql, params) => {
            calls.push({ sql, params });
            return [/^SELECT/.test(sql) ? rows : { affectedRows: 1 }];
        },
    }));
    return { calls, events };
}

test('updateNote locks the caller\'s row and writes inside one transaction', async (t) => {
    const { calls, events } = fakeConnection(t, [{ updated_at: STAMP }]);

    const problem = await updateNote(7, 3, { title: 'a', body: 'b' }, new Date(STAMP));

    assert.strictEqual(problem, null);
    assert.match(calls[0].sql, /SELECT .*updated_at FROM notes WHERE id = \? AND user_id = \? FOR UPDATE/);
    assert.deepStrictEqual(calls[0].params, [3, 7]);
    assert.match(
        calls[1].sql,
        /UPDATE notes SET title = \?, body = \?, updated_at = GREATEST\(CURRENT_TIMESTAMP, updated_at \+ INTERVAL 1 SECOND\) WHERE id = \? AND user_id = \?/
    );
    assert.deepStrictEqual(calls[1].params, ['a', 'b', 3, 7]);
    assert.deepStrictEqual(events, ['begin', 'commit', 'release']);
});

test('updateNote reports a missing row and writes nothing', async (t) => {
    const { calls } = fakeConnection(t, []);

    assert.strictEqual(await updateNote(7, 3, { body: 'b' }, STAMP), NOTE_MISSING);
    assert.strictEqual(calls.length, 1);
});

test('updateNote reports a stale stamp and writes nothing', async (t) => {
    const { calls } = fakeConnection(t, [{ updated_at: STAMP }]);
    const older = new Date('2026-03-05T11:59:59Z');

    assert.strictEqual(await updateNote(7, 3, { body: 'b' }, older), NOTE_STALE);
    assert.strictEqual(calls.length, 1);
});
