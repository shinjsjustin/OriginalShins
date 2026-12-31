import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import useReadingDay from './useReadingDay';

const STORE_KEY = 'analyze.lastShownChapter';
const JOHN_3 = { bookId: 43, chapter: 3 };
const JOHN_4 = { bookId: 43, chapter: 4 };

let posts;
let status;
let now;

const respond = () => Promise.resolve({
    ok: status < 400,
    status,
    json: () => Promise.resolve({}),
});

beforeEach(() => {
    sessionStorage.clear();
    posts = [];
    status = 204;
    now = 1000000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    global.fetch = jest.fn((url, options) => {
        posts.push({ url, method: options.method, body: JSON.parse(options.body) });
        return respond();
    });
});

afterEach(() => {
    jest.restoreAllMocks();
});

const settle = () => act(async () => {});

const mountHook = async (props = {}, { entry = '/analyze', strict = false } = {}) => {
    const hook = renderHook(useReadingDay, {
        initialProps: { position: JOHN_3, restored: null, isPaused: false, ...props },
        wrapper: ({ children }) => {
            const router = <MemoryRouter initialEntries={[entry]}>{children}</MemoryRouter>;
            return strict ? <React.StrictMode>{router}</React.StrictMode> : router;
        },
    });
    await settle();
    return hook;
};

const returnToTab = async () => {
    await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('focus'));
    });
};

const bodies = () => posts.map(post => post.body);

test('posts a restored saved chapter once, as { bookId, chapter }', async () => {
    await mountHook({ restored: JOHN_3 }, { strict: true });

    expect(posts).toHaveLength(1);
    expect(posts[0].url).toMatch(/\/user\/reading-days$/);
    expect(posts[0].method).toBe('POST');
    expect(posts[0].body).toEqual({ bookId: 43, chapter: 3 });
});

test('posts nothing when the restored chapter is not the one showing', async () => {
    await mountHook({ restored: { bookId: 43, chapter: 99 } });

    expect(posts).toHaveLength(0);
});

test('posts on a reload of the chapter the tab last showed', async () => {
    sessionStorage.setItem(STORE_KEY, '43.3');

    await mountHook({}, { entry: '/analyze?l=43.3', strict: true });

    expect(bodies()).toEqual([JOHN_3]);
});

test('posts nothing on a link to a chapter the tab did not last show', async () => {
    sessionStorage.setItem(STORE_KEY, '43.4');

    await mountHook({}, { entry: '/analyze?l=43.3' });

    expect(posts).toHaveLength(0);
    expect(sessionStorage.getItem(STORE_KEY)).toBe('43.3');
});

test('posts nothing for a default chapter the URL did not name', async () => {
    sessionStorage.setItem(STORE_KEY, '43.3');

    await mountHook({}, { entry: '/analyze' });

    expect(posts).toHaveLength(0);
});

test('a move is not posted, and becomes the chapter the tab last showed', async () => {
    const hook = await mountHook();

    hook.rerender({ position: JOHN_4, restored: null, isPaused: false });
    await settle();

    expect(posts).toHaveLength(0);
    expect(sessionStorage.getItem(STORE_KEY)).toBe('43.4');
});

test('returning to the tab posts the current chapter once for both events', async () => {
    const hook = await mountHook();
    hook.rerender({ position: JOHN_4, restored: null, isPaused: false });

    await returnToTab();

    expect(bodies()).toEqual([JOHN_4]);
});

test('posts the same chapter again only after 5 seconds', async () => {
    await mountHook();
    await returnToTab();

    now += 4999;
    await returnToTab();
    expect(posts).toHaveLength(1);

    now += 1;
    await returnToTab();
    expect(posts).toHaveLength(2);
});

test('posts another chapter without waiting', async () => {
    const hook = await mountHook();
    await returnToTab();

    hook.rerender({ position: JOHN_4, restored: null, isPaused: false });
    await returnToTab();

    expect(bodies()).toEqual([JOHN_3, JOHN_4]);
});

test('a failed post stays silent and the next return tries again', async () => {
    status = 500;
    await mountHook();
    await returnToTab();

    status = 204;
    await returnToTab();

    expect(bodies()).toEqual([JOHN_3, JOHN_3]);
});

test('posts nothing while the tab is hidden', async () => {
    jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await mountHook();

    await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(posts).toHaveLength(0);
});

test('posts nothing and stores nothing while paused', async () => {
    await mountHook({ restored: JOHN_3, isPaused: true });
    await returnToTab();

    expect(posts).toHaveLength(0);
    expect(sessionStorage.getItem(STORE_KEY)).toBeNull();
});

test('storage errors do not throw, and returns still post', async () => {
    const fail = () => { throw new Error('storage denied'); };
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(key => (
        key === STORE_KEY ? fail() : null
    ));
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(fail);

    await mountHook({}, { entry: '/analyze?l=43.3' });
    await returnToTab();

    expect(bodies()).toEqual([JOHN_3]);
});
