const { test } = require('node:test');
const assert = require('node:assert');
const jwt = require('jsonwebtoken');
const isAuth = require('./isAuth');

const SECRET = 'test-secret';
process.env.JWT_SECRET = SECRET;

const run = (authorization) => {
    const req = { headers: { authorization } };
    const res = {
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        },
    };
    let passed = false;
    isAuth(req, res, () => {
        passed = true;
    });
    return { req, res, passed };
};

const sign = (secret, expiresIn) => jwt.sign({ id: 7 }, secret, { expiresIn });

test('answers 401 to an expired token', () => {
    const { res, passed } = run(`Bearer ${sign(SECRET, -60)}`);

    assert.strictEqual(res.statusCode, 401);
    assert.deepStrictEqual(res.body, { message: 'Token is INVALID' });
    assert.strictEqual(passed, false);
});

test('answers 401 when no token is sent', () => {
    const { res, passed } = run(undefined);

    assert.strictEqual(res.statusCode, 401);
    assert.deepStrictEqual(res.body, { message: 'Token is NULL' });
    assert.strictEqual(passed, false);
});

const BAD_TOKENS = [
    ['a malformed token', 'not-a-jwt'],
    ['a wrongly signed token', sign('other-secret', 60)],
    ['an expired, wrongly signed token', sign('other-secret', -60)],
    ['a scr_ key', 'scr_0123456789abcdef'],
];

for (const [name, token] of BAD_TOKENS) {
    test(`answers 403 to ${name}`, () => {
        const { res, passed } = run(`Bearer ${token}`);

        assert.strictEqual(res.statusCode, 403);
        assert.deepStrictEqual(res.body, { message: 'Token is INVALID' });
        assert.strictEqual(passed, false);
    });
}

test('passes a valid token through as req.user', () => {
    const { req, passed } = run(`Bearer ${sign(SECRET, 60)}`);

    assert.strictEqual(passed, true);
    assert.strictEqual(req.user.id, 7);
});
