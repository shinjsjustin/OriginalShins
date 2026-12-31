// Thin fetch wrapper for the protected JSON API.
//
// Every call attaches the Bearer token and turns a non-2xx response into an
// Error carrying a message fit to show a user — so callers handle one failure
// path instead of re-deriving status handling at each call site.

// Maps the status codes this API actually returns to user-facing copy.
// Anything unlisted falls through to a generic message rather than leaking a
// raw status line into the UI.
const MESSAGE_BY_STATUS = {
    400: 'That request was not valid.',
    401: 'Your session has expired. Please log in again.',
    403: 'Your session is no longer valid. Please log in again.',
    404: 'We could not find that.',
    // A topic slug is unique per user per book; the server rejects a repeat
    // within the same book rather than quietly renaming one of them.
    409: 'You already have one of those. Try a different name.',
    // The only 422 this API returns: PUT /api/ideas/:id/topics refusing to
    // link an idea to a topic in another book.
    422: 'A topic and an idea can only be linked when they are in the same book.',
    500: 'The server ran into a problem. Please try again.',
    503: 'Scripture data is not available yet.',
};

// 204 No Content is the success answer to every delete; there is no body to
// parse and asking for one would throw.
const NO_CONTENT = 204;

const messageForStatus = (status) =>
    MESSAGE_BY_STATUS[status] || `Request failed (${status}).`;

// A 403 also means an account whose access was removed; only its body says so.
const messageForResponse = async (response) => {
    if (response.status === 403) {
        try {
            const body = await response.json();
            if (body?.code === 'access_denied') return 'This account no longer has access.';
        } catch {
            // Unreadable body: the status message below still applies.
        }
    }
    return messageForStatus(response.status);
};

// Saving a note has its own wording for the two failures that leave the
// reader holding unsaved text.
const NOTE_SAVE_MESSAGE_BY_STATUS = {
    401: 'Your login expired. Your text is kept in this tab. Log in again and open this note to get it back.',
    409: 'This note changed on another device. Copy your text, reload the note, then add it back.',
};

export const saveNoteError = (err) => NOTE_SAVE_MESSAGE_BY_STATUS[err.status] || err.message;

// Calls `path` (relative to REACT_APP_URL) and resolves its parsed JSON body,
// or null for a 204. Defaults to GET; pass `method` and `body` to write.
// `body` is a plain object and is serialized here, so no call site repeats the
// Content-Type header or the stringify.
//
// Rejects with an Error whose `message` is displayable (and whose `status` is
// the HTTP status, when the server answered), or re-throws the AbortError
// untouched so callers can distinguish a cancelled request.
export const fetchJson = async (path, { signal, method = 'GET', body } = {}) => {
    const token = localStorage.getItem('token');
    const hasBody = body !== undefined;

    let response;
    try {
        response = await fetch(`${process.env.REACT_APP_URL}${path}`, {
            method,
            headers: {
                Authorization: `Bearer ${token}`,
                ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
            },
            body: hasBody ? JSON.stringify(body) : undefined,
            signal,
        });
    } catch (err) {
        if (err.name === 'AbortError') {
            throw err;
        }
        throw new Error('Could not reach the server. Check your connection.');
    }

    if (!response.ok) {
        const error = new Error(await messageForResponse(response));
        error.status = response.status;
        throw error;
    }

    if (response.status === NO_CONTENT) {
        return null;
    }

    try {
        return await response.json();
    } catch {
        throw new Error('The server returned a response we could not read.');
    }
};
