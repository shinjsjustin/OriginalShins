const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const bodyParser = require('body-parser');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const db = require('../db/db');
const { createLoginLimiter } = require('../lib/loginLimit');
const { createAuthRouter } = require('./auth');

process.env.JWT_SECRET = 'auth-test-secret';

const PASSWORD = 'right horse';
const HASH = bcrypt.hashSync(PASSWORD, 4);
const ACCOUNTS = {
    'a@b.test': { id: 7, email: 'a@b.test', password: HASH, access_level: 1 },
    'zero@b.test': { id: 8, email: 'zero@b.test', password: HASH, access_level: 0 },
};
const RIGHT = { email: 'a@b.test', password: PASSWORD };
const WRONG = { email: 'a@b.test', password: 'nope' };
const UNKNOWN = { email: 'nobody@b.test', password: 'nope' };
const BAD_LOGIN = { error: 'Wrong email or password.' };
const BLOCKED = { error: 'Too many failed logins. Try again in a few minutes.' };
const WINDOW = 15 * 60 * 1000;
const HOME = '203.0.113.1';
const ELSEWHERE = '203.0.113.2';

const findAccount = async (sql, [email]) => [ACCOUNTS[email] ? [ACCOUNTS[email]] : []];

async function withRouter(fn, query = findAccount) {
    const clock = { time: 1000 };
    const execute = test.mock.method(db, 'execute', query);
    const compare = test.mock.method(bcrypt, 'compare');
    const app = express();
    app.set('trust proxy', 1);
    app.use(bodyParser.json());
    app.use(createAuthRouter({ limiter: createLoginLimiter({ now: () => clock.time }) }));
    const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    const login = async (body, address = HOME) => {
        const res = await fetch(`http://127.0.0.1:${server.address().port}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': address },
            body: JSON.stringify(body),
        });
        return { status: res.status, retryAfter: res.headers.get('retry-after'), body: await res.json() };
    };
    const failTimes = async (times) => {
        for (let i = 0; i < times; i += 1) assert.strictEqual((await login(WRONG)).status, 401);
    };
    try {
        await fn({ login, failTimes, clock, execute, compare });
    } finally {
        await new Promise((resolve) => server.close(resolve));
        execute.mock.restore();
        compare.mock.restore();
    }
}

test('an unknown email and a wrong password answer the same after one compare each', async () => {
    await withRouter(async ({ login, compare }) => {
        const wrong = await login(WRONG);
        assert.strictEqual(compare.mock.callCount(), 1);
        const unknown = await login(UNKNOWN);
        assert.strictEqual(compare.mock.callCount(), 2);

        assert.strictEqual(wrong.status, 401);
        assert.deepStrictEqual(wrong.body, BAD_LOGIN);
        assert.deepStrictEqual(unknown, wrong);
        // A real hash at register's cost, so the unknown email takes as long.
        assert.strictEqual(bcrypt.getRounds(compare.mock.calls[1].arguments[1]), 10);
    });
});

test('after 10 failures the address gets 429 before any read, even with the right password', async () => {
    await withRouter(async ({ login, failTimes, clock, execute, compare }) => {
        await failTimes(10);
        clock.time += 60 * 1000;
        const reads = execute.mock.callCount();

        const res = await login(RIGHT);

        assert.deepStrictEqual(res, { status: 429, retryAfter: '840', body: BLOCKED });
        assert.strictEqual(execute.mock.callCount(), reads);
        assert.strictEqual(compare.mock.callCount(), 10);
    });
});

test('another address still logs in, and the blocked one can once the window passes', async () => {
    await withRouter(async ({ login, failTimes, clock }) => {
        await failTimes(10);
        assert.strictEqual((await login(RIGHT, ELSEWHERE)).status, 200);

        clock.time += WINDOW;
        const res = await login(RIGHT);

        assert.strictEqual(res.status, 200);
        assert.strictEqual(jwt.verify(res.body.token, process.env.JWT_SECRET).id, 7);
    });
});

test('a success neither counts nor erases earlier failures', async () => {
    await withRouter(async ({ login, failTimes }) => {
        await failTimes(9);
        assert.strictEqual((await login(RIGHT)).status, 200);
        await failTimes(1);
        assert.strictEqual((await login(RIGHT)).status, 429);
    });
});

test('eleven wrong logins sent at once run at most 10 password checks', async () => {
    await withRouter(async ({ login, compare }) => {
        const results = await Promise.all(Array.from({ length: 11 }, () => login(WRONG)));

        assert.strictEqual(compare.mock.callCount(), 10);
        assert.strictEqual(results.filter((r) => r.status === 429).length, 1);
    });
});

test('a level 0 account with the right password gets 403, no token, and uses no slot', async () => {
    await withRouter(async ({ login }) => {
        const zero = { email: 'zero@b.test', password: PASSWORD };
        for (let i = 0; i < 11; i += 1) {
            const res = await login(zero);
            assert.strictEqual(res.status, 403);
            assert.deepStrictEqual(res.body, { error: 'This account does not have access.' });
        }
    });
});

test('server errors use no slot', async (t) => {
    t.mock.method(console, 'error', () => {});
    const broken = async () => { throw new Error('db down'); };
    await withRouter(async ({ login }) => {
        for (let i = 0; i < 11; i += 1) {
            assert.strictEqual((await login(RIGHT)).status, 500);
        }
    }, broken);
});

test('a missing or non-string email or password answers 400 without a read', async () => {
    const bodies = [
        { email: ['a@b.test'], password: PASSWORD },
        { email: 'a@b.test', password: 12345 },
        { email: { $ne: '' }, password: PASSWORD },
        { email: 'a@b.test' },
        { email: '', password: PASSWORD },
    ];
    await withRouter(async ({ login, execute }) => {
        for (const body of bodies) {
            assert.strictEqual((await login(body)).status, 400);
        }
        assert.strictEqual(execute.mock.callCount(), 0);
    });
});
