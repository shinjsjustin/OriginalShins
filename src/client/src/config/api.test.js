import { fetchJson, saveNoteError } from './api';

const originalFetch = global.fetch;

afterEach(() => {
    global.fetch = originalFetch;
});

const failWith = (status) => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status });
};

const rejectionOf = (promise) =>
    promise.then(
        () => {
            throw new Error('expected a rejection');
        },
        (err) => err
    );

test.each([
    [401, 'Your session has expired. Please log in again.'],
    [409, 'You already have one of those. Try a different name.'],
    [418, 'Request failed (418).'],
])('a %i response rejects with its status and message', async (status, message) => {
    failWith(status);

    const err = await rejectionOf(fetchJson('/notes/1'));

    expect(err.status).toBe(status);
    expect(err.message).toBe(message);
});

const SESSION_INVALID = 'Your session is no longer valid. Please log in again.';

test.each([
    [
        'code access_denied',
        async () => ({ message: 'Access denied', code: 'access_denied' }),
        'This account no longer has access.',
    ],
    ['another body', async () => ({ message: 'Token is INVALID' }), SESSION_INVALID],
    ['a null body', async () => null, SESSION_INVALID],
    [
        'an unreadable body',
        async () => {
            throw new SyntaxError('Unexpected token <');
        },
        SESSION_INVALID,
    ],
])('a 403 with %s rejects with its message', async (_name, json, message) => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 403, json });

    const err = await rejectionOf(fetchJson('/notes/1'));

    expect(err.status).toBe(403);
    expect(err.message).toBe(message);
});

test('a network failure rejects with no status', async () => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    const err = await rejectionOf(fetchJson('/notes/1'));

    expect(err.status).toBeUndefined();
    expect(err.message).toBe('Could not reach the server. Check your connection.');
});

test('an abort is re-thrown untouched', async () => {
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });
    global.fetch = jest.fn().mockRejectedValue(abort);

    await expect(fetchJson('/notes/1')).rejects.toBe(abort);
});

test.each([
    [
        409,
        'This note changed on another device. Copy your text, reload the note, then add it back.',
    ],
    [
        401,
        'Your login expired. Your text is kept in this tab. Log in again and open this note to get it back.',
    ],
    [500, 'The server ran into a problem. Please try again.'],
])('saveNoteError for a failed save with status %i', async (status, shown) => {
    failWith(status);

    const err = await rejectionOf(fetchJson('/notes/1', { method: 'PATCH', body: {} }));

    expect(saveNoteError(err)).toBe(shown);
});

test('saveNoteError keeps the message of an error with no status', () => {
    expect(saveNoteError(new Error('Could not reach the server.'))).toBe(
        'Could not reach the server.'
    );
});
