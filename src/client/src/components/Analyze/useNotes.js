import { useCallback, useEffect, useState } from 'react';
import { fetchJson, saveNoteError } from '../../config/api';
import { clearNoteDraft, settleNoteDraft } from '../../config/noteDrafts';

// The notes for one chapter, plus every write that can change them.
//
// Reads and writes live together so that `revision` can exist: it counts writes
// and is bumped by each one, which both refetches this hook's own lists and —
// because it is passed down to the scripture panels as a fetch dependency —
// repaints their highlights. A note created from a selection therefore shows up
// as a highlight without any component having to reconcile a reference list by
// hand.
const useNotes = (position) => {
    const [notes, setNotes] = useState([]);
    const [unreferenced, setUnreferenced] = useState([]);
    // The chapter whose answer is on screen; loading means it is not this one.
    // A revision refetch of the same chapter leaves it set, so the lists stay.
    const [answeredKey, setAnsweredKey] = useState(null);
    const [error, setError] = useState('');
    const [actionError, setActionError] = useState('');
    // True when a save was refused for an expired login, which the panel
    // answers with a way to log in again.
    const [needsLogin, setNeedsLogin] = useState(false);
    const [revision, setRevision] = useState(0);

    const { bookId, chapter } = position;
    const key = `${bookId}.${chapter}`;
    const isLoading = answeredKey !== key;

    useEffect(() => {
        const controller = new AbortController();

        fetchJson(`/notes?bookId=${bookId}&chapter=${chapter}`, { signal: controller.signal })
            .then(data => {
                setNotes(data.notes || []);
                setUnreferenced(data.unreferenced || []);
                setError('');
            })
            .catch(err => {
                if (err.name === 'AbortError') return;
                setNotes([]);
                setUnreferenced([]);
                setError(err.message);
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setAnsweredKey(key);
                }
            });

        return () => controller.abort();
    }, [bookId, chapter, key, revision]);

    // Every mutation is the same shape: run it, surface any failure as a
    // message the panel can show, and on success bump the revision so both the
    // list and the highlights reload from the server rather than from a guess
    // about what the write did.
    const run = useCallback(async (operation, onError) => {
        try {
            const result = await operation();
            setActionError('');
            setNeedsLogin(false);
            setRevision(previous => previous + 1);
            return result;
        } catch (err) {
            setActionError(err.message);
            setNeedsLogin(false);
            if (onError) onError(err);
            return null;
        }
    }, []);

    // One endpoint, two creation paths: `reference` is simply absent for a
    // standalone note.
    const createNote = useCallback((body = {}) => run(
        () => fetchJson('/notes', { method: 'POST', body }).then(data => data.note)
    ), [run]);

    // `onNewer` receives the server's copy when the save was refused as stale.
    // The draft and its stamp are left as they were.
    const updateNote = useCallback((noteId, changes, onNewer) => run(
        async () => {
            const { note } = await fetchJson(`/notes/${noteId}`, { method: 'PATCH', body: changes });
            settleNoteDraft(noteId, changes, note.updatedAt);
            return note;
        },
        err => {
            setActionError(saveNoteError(err));
            setNeedsLogin(err.status === 401);
            if (err.status !== 409) return;

            fetchJson(`/notes/${noteId}`)
                .then(data => onNewer(data.note))
                // The conflict message already on screen still stands.
                .catch(() => {});
        }
    ), [run]);

    const removeNote = useCallback((noteId) => run(
        async () => {
            await fetchJson(`/notes/${noteId}`, { method: 'DELETE' });
            clearNoteDraft(noteId);
            return true;
        }
    ), [run]);

    const addReference = useCallback((noteId, reference) => run(
        () => fetchJson(`/notes/${noteId}/references`, { method: 'POST', body: reference })
            .then(data => data.note)
    ), [run]);

    const removeReference = useCallback((referenceId) => run(
        () => fetchJson(`/references/${referenceId}`, { method: 'DELETE' }).then(() => true)
    ), [run]);

    // The note's complete idea set, replaced in one call. References are added
    // and removed one at a time because each is its own act of anchoring; idea
    // links come from a multi-select that already knows the whole membership,
    // so it sends the whole membership. An empty array is a legal save that
    // leaves the note filed under nothing.
    const setNoteIdeas = useCallback((noteId, ideaIds) => run(
        () => fetchJson(`/notes/${noteId}/ideas`, { method: 'PUT', body: { ideaIds } })
            .then(data => data.note)
    ), [run]);

    // The note's complete DIRECT topic set, replaced in one call — the mirror
    // of setNoteIdeas above, and a separate membership from it. A note may sit
    // under a topic directly, under an idea that sits under that topic, or
    // both; writing this one leaves the idea set alone.
    const setNoteTopics = useCallback((noteId, topicIds) => run(
        () => fetchJson(`/notes/${noteId}/topics`, { method: 'PUT', body: { topicIds } })
            .then(data => data.note)
    ), [run]);

    const dismissActionError = useCallback(() => {
        setActionError('');
        setNeedsLogin(false);
    }, []);

    return {
        notes,
        unreferenced,
        isLoading,
        error,
        actionError,
        needsLogin,
        dismissActionError,
        revision,
        createNote,
        updateNote,
        removeNote,
        addReference,
        removeReference,
        setNoteIdeas,
        setNoteTopics,
    };
};

export default useNotes;
