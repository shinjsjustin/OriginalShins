const test = require('node:test');
const assert = require('node:assert');
const { parseUpdateNote } = require('./noteInput');

const STAMP = '2026-03-05T12:00:00.000Z';

test('parseUpdateNote returns updatedAt apart from the changes', () => {
    assert.deepStrictEqual(parseUpdateNote({ body: 'b', updatedAt: STAMP }), {
        value: { changes: { body: 'b' }, updatedAt: new Date(STAMP) },
    });
});

test('parseUpdateNote accepts a patch with no updatedAt', () => {
    assert.deepStrictEqual(parseUpdateNote({ title: 't' }), {
        value: { changes: { title: 't' }, updatedAt: undefined },
    });
});

test('parseUpdateNote rejects a malformed updatedAt', () => {
    const malformed = [null, 5, '', 'yesterday', '2026-03-05', '2026-13-05T12:00:00.000Z', [STAMP]];
    for (const updatedAt of malformed) {
        assert.deepStrictEqual(
            parseUpdateNote({ body: 'b', updatedAt }),
            { error: 'updatedAt must be an ISO date string' },
            JSON.stringify(updatedAt)
        );
    }
});

test('parseUpdateNote does not count updatedAt as a change', () => {
    assert.deepStrictEqual(parseUpdateNote({ updatedAt: STAMP }), {
        error: 'request body must contain at least one of: title, body',
    });
});
