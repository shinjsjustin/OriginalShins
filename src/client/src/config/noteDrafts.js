import { jwtDecode } from 'jwt-decode';

// Unsaved note text, kept in the tab so it survives an expired login.
const PREFIX = 'noteDraft:';

// Expiry is deliberately ignored: an expired login is what drafts exist for.
const keyFor = (noteId) => {
    const { id } = jwtDecode(localStorage.getItem('token'));
    return id ? `${PREFIX}${id}:${noteId}` : null;
};

// Storage can be missing or full, and the token may not decode. A draft is a
// safety net, so none of that may break the editor using it.
const attempt = (action) => {
    try {
        return action();
    } catch {
        return null;
    }
};

const isDraft = value => ['title', 'body', 'updatedAt']
    .every(field => typeof value?.[field] === 'string');

export const readNoteDraft = noteId => attempt(() => {
    const key = keyFor(noteId);
    if (!key) return null;
    const draft = JSON.parse(sessionStorage.getItem(key));
    return isDraft(draft) ? draft : null;
});

export const writeNoteDraft = (noteId, { title, body, updatedAt }) => attempt(() => {
    const key = keyFor(noteId);
    if (key) sessionStorage.setItem(key, JSON.stringify({ title, body, updatedAt }));
});

export const clearNoteDraft = noteId => attempt(() => {
    const key = keyFor(noteId);
    if (key) sessionStorage.removeItem(key);
});

// After a save: text typed since it was sent is still unsaved, and now builds
// on the version that save made.
export const settleNoteDraft = (noteId, sent, updatedAt) => {
    const draft = readNoteDraft(noteId);
    if (!draft) return;
    if (draft.title === sent.title && draft.body === sent.body) {
        clearNoteDraft(noteId);
        return;
    }
    writeNoteDraft(noteId, { ...draft, updatedAt });
};

export const clearAllNoteDrafts = () => attempt(() => {
    // Collected first: removing while indexing would skip entries.
    Array.from({ length: sessionStorage.length }, (_, index) => sessionStorage.key(index))
        .filter(key => key.startsWith(PREFIX))
        .forEach(key => sessionStorage.removeItem(key));
});
