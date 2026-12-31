import { readNoteDraft, writeNoteDraft, clearNoteDraft, clearAllNoteDrafts, settleNoteDraft } from './noteDrafts';

// An unsigned JWT: jwt-decode reads the payload and checks no signature.
const tokenFor = payload => [{ alg: 'HS256' }, payload]
    .map(part => btoa(JSON.stringify(part)))
    .concat('signature')
    .join('.');

const signIn = payload => localStorage.setItem('token', tokenFor(payload));

const DRAFT = { title: 'On grace', body: 'typed text', updatedAt: '2026-01-02T03:04:05.000Z' };

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    signIn({ id: 7, exp: 4102444800 });
});

test('reads back a written draft', () => {
    writeNoteDraft(3, DRAFT);

    expect(readNoteDraft(3)).toEqual(DRAFT);
});

test('reads the draft under a new, expired token for the same user', () => {
    writeNoteDraft(3, DRAFT);
    signIn({ id: 7, exp: 1 });

    expect(readNoteDraft(3)).toEqual(DRAFT);
});

test('never reads the draft of another user or another note', () => {
    writeNoteDraft(3, DRAFT);

    expect(readNoteDraft(4)).toBeNull();
    signIn({ id: 8 });
    expect(readNoteDraft(3)).toBeNull();
});

test.each([
    ['no token', null],
    ['a token that does not decode', 'not-a-jwt'],
    ['a token with no id', tokenFor({ email: 'a@example.com' })],
    ['a token with a null payload', `${btoa('{}')}.${btoa('null')}.signature`],
])('stores and reads nothing with %s', (_, token) => {
    localStorage.clear();
    if (token) localStorage.setItem('token', token);

    writeNoteDraft(3, DRAFT);

    expect(sessionStorage.length).toBe(0);
    expect(readNoteDraft(3)).toBeNull();
});

afterEach(() => jest.restoreAllMocks());

test('clears one draft and leaves the others', () => {
    writeNoteDraft(3, DRAFT);
    writeNoteDraft(4, DRAFT);

    clearNoteDraft(3);

    expect(readNoteDraft(3)).toBeNull();
    expect(readNoteDraft(4)).toEqual(DRAFT);
});

test('clears every draft of every user and leaves other stored values', () => {
    sessionStorage.setItem('other', 'kept');
    writeNoteDraft(3, DRAFT);
    writeNoteDraft(4, DRAFT);
    signIn({ id: 8 });
    writeNoteDraft(3, DRAFT);

    clearAllNoteDrafts();

    expect(sessionStorage.length).toBe(1);
    expect(sessionStorage.getItem('other')).toBe('kept');
});

test.each([
    ['is not JSON', '{oops'],
    ['is null', 'null'],
    ['is not an object', '"text"'],
    ['has no title', JSON.stringify({ body: 'b', updatedAt: 'u' })],
    ['has a non-string body', JSON.stringify({ title: 't', body: 1, updatedAt: 'u' })],
    ['has no updatedAt', JSON.stringify({ title: 't', body: 'b' })],
])('reads null when the stored value %s', (_, stored) => {
    writeNoteDraft(3, DRAFT);
    sessionStorage.setItem(sessionStorage.key(0), stored);

    expect(readNoteDraft(3)).toBeNull();
});

test.each(['getItem', 'setItem', 'removeItem', 'key'])('never throws when storage %s throws', (method) => {
    writeNoteDraft(3, DRAFT);
    jest.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error('QuotaExceededError');
    });

    expect(() => {
        writeNoteDraft(3, DRAFT);
        readNoteDraft(3);
        clearNoteDraft(3);
        clearAllNoteDrafts();
    }).not.toThrow();
});

test('reads null when storage is missing', () => {
    jest.spyOn(window, 'sessionStorage', 'get').mockReturnValue(undefined);

    expect(() => {
        writeNoteDraft(3, DRAFT);
        clearNoteDraft(3);
        clearAllNoteDrafts();
    }).not.toThrow();
    expect(readNoteDraft(3)).toBeNull();
});

const NEW_STAMP = '2026-01-02T03:04:06.000Z';

test('settling clears a draft that holds the text that was sent', () => {
    writeNoteDraft(3, DRAFT);

    settleNoteDraft(3, { title: 'On grace', body: 'typed text' }, NEW_STAMP);

    expect(sessionStorage.length).toBe(0);
});

test.each([
    ['title', { title: 'On mercy', body: 'typed text' }],
    ['body', { title: 'On grace', body: 'older text' }],
])('settling keeps newer %s text and takes the new stamp', (_, sent) => {
    writeNoteDraft(3, DRAFT);

    settleNoteDraft(3, sent, NEW_STAMP);

    expect(readNoteDraft(3)).toEqual({ ...DRAFT, updatedAt: NEW_STAMP });
});

test('settling a note with no draft stores none', () => {
    settleNoteDraft(3, { title: 'On grace', body: 'typed text' }, NEW_STAMP);

    expect(sessionStorage.length).toBe(0);
});
