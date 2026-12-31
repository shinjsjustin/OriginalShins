const test = require('node:test');
const assert = require('node:assert');

const { createLoginLimiter } = require('./loginLimit');

const MINUTE = 60 * 1000;
const WINDOW = 15 * MINUTE;

const setup = () => {
    const clock = { time: 1000 };
    const attempts = new Map();
    const limiter = createLoginLimiter({ now: () => clock.time, attempts });
    return { clock, attempts, limiter };
};

const fail = (limiter, address, times) => {
    for (let i = 0; i < times; i += 1) limiter.take(address);
};

test('allows 10 attempts from one address and blocks the 11th', () => {
    const { limiter } = setup();
    for (let i = 0; i < 10; i += 1) {
        assert.strictEqual(limiter.take('a').retryAfter, undefined);
    }
    assert.deepStrictEqual(limiter.take('a'), { retryAfter: 900 });
});

test('counts each address separately', () => {
    const { limiter } = setup();
    fail(limiter, 'a', 10);
    assert.strictEqual(limiter.take('b').retryAfter, undefined);
});

test('reports the seconds until the oldest failure leaves the window, rounded up', () => {
    const { clock, limiter } = setup();
    fail(limiter, 'a', 10);
    clock.time += WINDOW - 1500;
    assert.deepStrictEqual(limiter.take('a'), { retryAfter: 2 });
});

test('allows the address again once the window passes', () => {
    const { clock, limiter } = setup();
    fail(limiter, 'a', 10);
    clock.time += WINDOW;
    assert.strictEqual(limiter.take('a').retryAfter, undefined);
});

test('a released slot does not count and does not erase earlier failures', () => {
    const { limiter } = setup();
    fail(limiter, 'a', 9);
    const slot = limiter.take('a');
    slot.release();
    slot.release();
    assert.strictEqual(limiter.take('a').retryAfter, undefined);
    assert.deepStrictEqual(limiter.take('a'), { retryAfter: 900 });
});

test('drops addresses whose failures have all expired', () => {
    const { clock, attempts, limiter } = setup();
    fail(limiter, 'a', 3);
    fail(limiter, 'b', 1);
    clock.time += WINDOW;
    limiter.take('c');
    assert.deepStrictEqual([...attempts.keys()], ['c']);
});

test('keeps no entry for an address whose only slot was released', () => {
    const { attempts, limiter } = setup();
    limiter.take('a').release();
    assert.strictEqual(attempts.size, 0);
});
