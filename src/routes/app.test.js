const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const bcrypt = require('bcryptjs');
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

// The one account's level and its one API key; the key join honors the level asked for.
const SCROLL_KEY = 'scr_app_test';
const LEVEL_SELECT = /^\s*SELECT access_level FROM admin/;
let accessLevel = 1;

const EMAIL = 'a@b.test';
const PASSWORD = 'right horse';
const PASSWORD_HASH = bcrypt.hashSync(PASSWORD, 4);
const PROFILE = { id: USER_ID, name: 'A', email: EMAIL };

const fakeQuery = async (sql, params) => {
    if (/FROM admin WHERE email/.test(sql)) {
        return [[{ ...PROFILE, password: PASSWORD_HASH, access_level: accessLevel }]];
    }
    if (/SELECT id, name, email, access_level FROM admin/.test(sql)) {
        return [[{ ...PROFILE, access_level: accessLevel }]];
    }
    if (LEVEL_SELECT.test(sql)) return [[{ access_level: accessLevel }]];
    if (/FROM api_keys\s+JOIN admin/.test(sql)) {
        return [accessLevel >= params[1] ? [{ id: 3, user_id: USER_ID }] : []];
    }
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
    const send = (method, path, body, token = TOKEN) => fetch(`http://127.0.0.1:${server.address().port}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
    });
    try {
        return await fn(send, { execute, getConnection });
    } finally {
        accessLevel = 1;
        await new Promise((resolve) => server.close(resolve));
        execute.mock.restore();
        getConnection.mock.restore();
    }
}

// Every query but the access check isAuth makes first.
const routeQueries = (execute) => execute.mock.calls.filter((c) => !LEVEL_SELECT.test(c.arguments[0]));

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
                assert.strictEqual(routeQueries(execute).length, 0);
                assert.strictEqual(getConnection.mock.callCount(), 0);
            });
        });

        test(`updating a ${tier.name} with over-cap ${label} answers 400 and writes nothing`, async () => {
            await withApp(async (send, { execute }) => {
                const res = await send('PATCH', `${tier.path}/1`, { [tier.field]: text });

                assert.strictEqual(res.status, 400);
                assert.deepStrictEqual(await res.json(), { error });
                assert.strictEqual(routeQueries(execute).length, 0);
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

for (const path of ['/api/nope', '/api']) {
    test(`GET ${path} answers a JSON 404`, async () => {
        const logged = test.mock.method(console, 'error', () => {});
        try {
            await withApp(async (send) => {
                const res = await send('GET', path);

                assert.strictEqual(res.status, 404);
                assert.deepStrictEqual(await res.json(), { error: 'Endpoint not found' });
            });
        } finally {
            logged.mock.restore();
        }
    });
}

test('page paths outside /api still reach the React catch-all', async () => {
    // The build is not there under test, so record which file would be sent.
    const sendFile = test.mock.method(app.response, 'sendFile', function (file) {
        this.send(file);
    });
    try {
        await withApp(async (send) => {
            for (const path of ['/analyze', '/apiary']) {
                const res = await send('GET', path);

                assert.strictEqual(res.status, 200, path);
                assert.match(await res.text(), /client\/build\/index\.html$/);
            }
        });
    } finally {
        sendFile.mock.restore();
    }
});

const DENIED = { message: 'Access denied', code: 'access_denied' };

test('a level 1 account reads and writes through the app', async () => {
    await withApp(async (send, { execute }) => {
        assert.strictEqual((await send('GET', '/api/notes/1')).status, 200);
        assert.strictEqual((await send('POST', '/api/notes', { body: 'hi' })).status, 201);
        assert.strictEqual(writtenTo(execute, /INSERT INTO notes/)[2], 'hi');
    });
});

test('a level 1 account logs in and its token reads its profile and saves a note', async () => {
    await withApp(async (send, { execute }) => {
        const login = await send('POST', '/api/auth/login', { email: EMAIL, password: PASSWORD });
        assert.strictEqual(login.status, 200);
        const { token } = await login.json();

        const me = await send('GET', '/api/user/me', undefined, token);
        assert.strictEqual(me.status, 200);
        assert.deepStrictEqual(await me.json(), { ...PROFILE, access_level: 1 });

        assert.strictEqual((await send('POST', '/api/notes', { body: 'hi' }, token)).status, 201);
        assert.strictEqual(writtenTo(execute, /INSERT INTO notes/)[2], 'hi');
    });
});

test('lowering an account to 0 refuses its next request, though the token claims level 1', async () => {
    await withApp(async (send, { execute }) => {
        assert.strictEqual((await send('GET', '/api/notes/1')).status, 200);
        accessLevel = 0;
        const reads = routeQueries(execute).length;

        const res = await send('POST', '/api/notes', { body: 'hi' });

        assert.strictEqual(res.status, 403);
        assert.deepStrictEqual(await res.json(), DENIED);
        assert.strictEqual(routeQueries(execute).length, reads);
    });
});

test('a scr_ key works at level 1 and is refused at level 0', async () => {
    await withApp(async (send) => {
        const read = () => send('GET', '/api/agent/scrolls', undefined, SCROLL_KEY);
        assert.strictEqual((await read()).status, 200);
        accessLevel = 0;
        assert.strictEqual((await read()).status, 403);
    });
});
