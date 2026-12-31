const { test } = require('node:test');
const assert = require('node:assert');
const jwt = require('jsonwebtoken');
const db = require('../db/db');
const isAuth = require('./isAuth');

const SECRET = 'test-secret';
process.env.JWT_SECRET = SECRET;

// Resolves once isAuth has either answered or called next.
const run = (authorization) => new Promise((resolve) => {
    const req = { headers: { authorization } };
    const res = {
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            resolve({ req, res: this, passed: false });
            return this;
        },
    };
    isAuth(req, res, () => resolve({ req, res, passed: true }));
});

const stubLevel = (t, rows) => t.mock.method(db, 'execute', async () => [rows]);

const sign = (secret, expiresIn) => jwt.sign({ id: 7 }, secret, { expiresIn });

test('answers 401 to an expired token without reading the database', async (t) => {
    const exec = stubLevel(t, [{ access_level: 1 }]);
    const { res, passed } = await run(`Bearer ${sign(SECRET, -60)}`);

    assert.strictEqual(res.statusCode, 401);
    assert.deepStrictEqual(res.body, { message: 'Token is INVALID' });
    assert.strictEqual(passed, false);
    assert.strictEqual(exec.mock.callCount(), 0);
});

test('answers 401 when no token is sent without reading the database', async (t) => {
    const exec = stubLevel(t, [{ access_level: 1 }]);
    const { res, passed } = await run(undefined);

    assert.strictEqual(res.statusCode, 401);
    assert.deepStrictEqual(res.body, { message: 'Token is NULL' });
    assert.strictEqual(passed, false);
    assert.strictEqual(exec.mock.callCount(), 0);
});

const BAD_TOKENS = [
    ['a malformed token', 'not-a-jwt'],
    ['a wrongly signed token', sign('other-secret', 60)],
    ['an expired, wrongly signed token', sign('other-secret', -60)],
    ['a scr_ key', 'scr_0123456789abcdef'],
];

for (const [name, token] of BAD_TOKENS) {
    test(`answers 403 to ${name} without reading the database`, async (t) => {
        const exec = stubLevel(t, [{ access_level: 1 }]);
        const { res, passed } = await run(`Bearer ${token}`);

        assert.strictEqual(res.statusCode, 403);
        assert.deepStrictEqual(res.body, { message: 'Token is INVALID' });
        assert.strictEqual(passed, false);
        assert.strictEqual(exec.mock.callCount(), 0);
    });
}

test('passes a valid token of a level 1 account through as req.user', async (t) => {
    const exec = stubLevel(t, [{ access_level: 1 }]);
    const { req, passed } = await run(`Bearer ${sign(SECRET, 60)}`);

    assert.strictEqual(passed, true);
    assert.strictEqual(req.user.id, 7);
    const [sql, params] = exec.mock.calls[0].arguments;
    assert.match(sql, /SELECT access_level FROM admin WHERE id = \?/);
    assert.deepStrictEqual(params, [7]);
});

const DENIED = { message: 'Access denied', code: 'access_denied' };

const REFUSED_ROWS = [
    ['the account is level 0, whatever the token claims', [{ access_level: 0 }]],
    ['the account is gone', []],
];

for (const [name, rows] of REFUSED_ROWS) {
    test(`answers 403 access_denied when ${name}`, async (t) => {
        stubLevel(t, rows);
        const token = jwt.sign({ id: 7, access: 9 }, SECRET);
        const { res, passed } = await run(`Bearer ${token}`);

        assert.strictEqual(res.statusCode, 403);
        assert.deepStrictEqual(res.body, DENIED);
        assert.strictEqual(passed, false);
    });
}

for (const [name, payload] of [['no id', {}], ['a non-numeric id', { id: 'x' }], ['id 0', { id: 0 }]]) {
    test(`answers 403 access_denied to a token with ${name}`, async (t) => {
        const exec = stubLevel(t, [{ access_level: 1 }]);
        const { res, passed } = await run(`Bearer ${jwt.sign(payload, SECRET)}`);

        assert.strictEqual(res.statusCode, 403);
        assert.deepStrictEqual(res.body, DENIED);
        assert.strictEqual(passed, false);
        assert.strictEqual(exec.mock.callCount(), 0);
    });
}

test('answers 500 and logs when the level lookup fails', async (t) => {
    t.mock.method(db, 'execute', async () => { throw new Error('db down'); });
    const logged = t.mock.method(console, 'error', () => {});
    const { res, passed } = await run(`Bearer ${sign(SECRET, 60)}`);

    assert.strictEqual(res.statusCode, 500);
    assert.strictEqual(passed, false);
    assert.strictEqual(logged.mock.callCount(), 1);
});
