const test = require('node:test');
const assert = require('node:assert');
const { parseTextField } = require('./textInput');

// 'é' is one character and two utf8 bytes.
const LIMITS = { fallback: '', maxLength: 10, maxBytes: 10 };
const TOO_LONG = { error: 'body must be 10 characters or fewer' };

test('a byte limit rejects text that is short in characters but long in bytes', () => {
    assert.deepStrictEqual(parseTextField('body', 'é'.repeat(5) + 'a', LIMITS), TOO_LONG);
});

test('a byte limit accepts text of exactly that many bytes', () => {
    assert.deepStrictEqual(parseTextField('body', 'é'.repeat(5), LIMITS), { value: 'é'.repeat(5) });
});

test('without a byte limit only characters are counted', () => {
    const text = 'é'.repeat(10);
    assert.deepStrictEqual(
        parseTextField('title', text, { fallback: '', maxLength: 10 }),
        { value: text }
    );
});
