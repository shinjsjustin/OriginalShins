import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchJson, saveNoteError } from '../../config/api';
import { LINK_HINTS } from './linkRules';

// The Thoughts page's corpus — topics, ideas, and the notes of whichever idea
// is open — plus every write the canvas and the pinned panel can make.
//
// ── One hook for three tiers, and why it is not three hooks ────────────────
//
// Analyze/useCollection holds ONE list, which suited the two pages that used to
// own these tiers — /ideas and /topics were separate, and a write on one of
// them was nothing to the other. This page is one canvas over all three tiers
// with one editing panel beside it, and a write to any tier changes what the
// others display: filing an idea under a topic changes that topic's idea count, and
// deleting an idea changes the note counts above it. Three hooks would mean
// three revisions, three loading flags and three error banners for what the
// reader experiences as one picture, and — worse — a write through one of them
// would leave the other two showing counts that are quietly wrong. So the
// `revision` trick from useCollection is kept and applied once: every
// successful write bumps a counter this effect depends on, and the whole page
// reloads from the server rather than from a guess about what the write did.
//
// ── Which notes are loaded, and why not all of them ────────────────────────
//
// The API has no whole-corpus note endpoint — GET /api/notes answers about one
// chapter — and the page needs none. Notes are drawn only in the idea view,
// ringing the one idea that is open, so `ideaId` decides what is fetched: null
// loads no notes at all. The idea's own payload lists them (title and anchor,
// no body), and the orbit shows a clamped body, so each is then fetched in
// full. That is 1 + N requests on entering an idea, N being the spec's ~20
// notes per idea; it is the price of not adding an endpoint, it is paid once
// per idea opened, and the N are in flight together.
//
// The passages are the one thing that IS an endpoint of its own, and it is one
// request for the whole ring rather than one per note — see
// GET /api/ideas/:id/passages. A note carries WHERE it is anchored and never
// what the passage says, so the verses behind those anchors have to be asked
// for; asking per note would have doubled the N above for a payload the server
// gathers in two queries. They are attached to the notes here, so nothing
// downstream has to join two lists by hand.
const TOPICS_PATH = '/topics';
const IDEAS_PATH = '/ideas';

// Where each link lives, keyed by "<parent tier>:<child tier>".
//
// The child is the side that OWNS the set — `PUT /api/notes/:id/ideas` replaces
// a note's whole set of ideas — and it is the side that appears in the URL.
//
// Keyed by the pair rather than by the child alone, which is what it used to be.
// That worked while a child owned exactly one set; a note now owns two (its
// ideas and its topics), and keying by `note` would send both of them to
// whichever endpoint the map happened to name — a full-set replace against the
// wrong membership, which silently empties the other one.
const LINK_TARGETS = Object.freeze({
    'idea:note': Object.freeze({
        detailPath: (id) => `/notes/${id}`,
        detailKey: 'note',
        setKey: 'ideas',
        linkPath: (id) => `/notes/${id}/ideas`,
        idsKey: 'ideaIds',
    }),
    'topic:idea': Object.freeze({
        detailPath: (id) => `/ideas/${id}`,
        detailKey: 'idea',
        setKey: 'topics',
        linkPath: (id) => `/ideas/${id}/topics`,
        idsKey: 'topicIds',
    }),
    'topic:note': Object.freeze({
        detailPath: (id) => `/notes/${id}`,
        detailKey: 'note',
        setKey: 'topics',
        linkPath: (id) => `/notes/${id}/topics`,
        idsKey: 'topicIds',
    }),
});

const isItem = (item) =>
    Boolean(item) && typeof item.itemType === 'string' && Number.isInteger(item.itemId);

/**
 * evaluateLink's pairs -> one write per set-owning item.
 *
 * The pairs arrive child-major — every partner for one owner adjacent — so an
 * owner named three times is three appends to one set and must be one PUT, not
 * three that each overwrite the last. Grouping is what makes that true.
 *
 * Validated again here rather than trusted: these are ids from a selection the
 * reader made, and the writes are full-set replacements against their corpus.
 * The hints are linkRules' own, so a refusal reads the same wherever it
 * surfaces.
 *
 * @returns { error } or { groups: [{ target, itemType, itemId, partnerIds }] }
 */
export const groupPairs = (pairs) => {
    if (!Array.isArray(pairs) || pairs.length === 0) return { error: LINK_HINTS.empty };

    const groups = new Map();

    for (const pair of pairs) {
        if (!Array.isArray(pair) || pair.length !== 2) return { error: LINK_HINTS.unknownType };

        const [partner, owner] = pair;
        if (!isItem(partner) || !isItem(owner)) return { error: LINK_HINTS.unknownType };

        // An unknown key is any pair that is not a real downward edge —
        // including an upward one, which is why there is no separate check for
        // that direction.
        const targetKey = `${partner.itemType}:${owner.itemType}`;
        const target = LINK_TARGETS[targetKey];
        if (!target) return { error: LINK_HINTS.unknownType };

        // The set, not just the item: one note has an idea set and a topic set,
        // and they are two writes to two endpoints.
        const key = `${targetKey}#${owner.itemId}`;
        const group = groups.get(key);

        groups.set(key, group
            ? { ...group, partnerIds: [...new Set([...group.partnerIds, partner.itemId])] }
            : { target, itemType: owner.itemType, itemId: owner.itemId, partnerIds: [partner.itemId] });
    }

    return { groups: [...groups.values()] };
};

// The owner's current set, read back before it is replaced. The endpoint takes
// the whole membership, so appending means knowing what is already there.
const readSet = async ({ target, itemId }) => {
    const payload = await fetchJson(target.detailPath(itemId));
    const item = payload[target.detailKey] || {};

    return {
        title: item.title || '',
        ids: (item[target.setKey] || []).map(row => row.id),
    };
};

// Appends and writes back, or does nothing when the pair is already linked.
// Append is what makes a re-link idempotent; skipping the PUT when it adds
// nothing keeps a redundant Link press from being a write at all.
//
// @returns whether anything was actually sent
const writeSet = async ({ target, itemId, partnerIds }, current) => {
    const added = partnerIds.filter(id => !current.includes(id));
    if (added.length === 0) return false;

    await fetchJson(target.linkPath(itemId), {
        method: 'PUT',
        body: { [target.idsKey]: [...current, ...added] },
    });

    return true;
};

// A failed link names the thing that failed — by title when the read got far
// enough to learn it, and by id when it did not.
const labelFor = ({ itemType, itemId }, title) =>
    `${itemType} ${title ? `"${title}"` : `#${itemId}`}`;

// Said out loud because the links before the failure are real and stay: the
// reader has to be told the run stopped part-way, not just that something
// broke, or they will press Link again and wonder why nothing changed.
const linkFailureMessage = (group, title, done, total, err) => {
    const label = labelFor(group, title);

    return done === 0
        ? `Could not link the ${label}. ${err.message}`
        : `Linked ${done} of ${total}, then could not link the ${label}. ${err.message}`;
};

// Passages arrive as one flat list for the whole idea, each carrying the
// `noteId` it belongs to. Grouped in one pass here rather than filtered per
// note, which would be a scan of the list for every card on the ring.
const groupByNoteId = (passages) => passages.reduce((byNoteId, passage) => ({
    ...byNoteId,
    [passage.noteId]: [...(byNoteId[passage.noteId] || []), passage],
}), {});

// The open idea's notes, and the book the idea itself says it is in.
//
// The book comes free: this is the read that already fetches the idea, and it
// is ownership-scoped rather than book-scoped, so it answers for an idea the
// book in scope does not contain. The page uses it to follow the idea to its
// own book — see Thoughts.js — which is why it is carried back rather than
// dropped on the floor with the rest of the payload.
const loadIdeaView = async (ideaId, signal) => {
    if (ideaId === null) return { notes: [], ideaBookId: null };

    const payload = await fetchJson(`/ideas/${ideaId}`, { signal });
    const rows = (payload.idea && payload.idea.notes) || [];

    // Fetched in the order the idea listed them, which is their sort_order —
    // the orbit's ring order is the stored one (see the spec's out-of-scope
    // list), so it must survive the second round trip. The passages go out
    // alongside the bodies rather than after them: neither read depends on the
    // other, and the ring should not open a beat later than it has to.
    const [details, passagePayload] = await Promise.all([
        Promise.all(rows.map(row => fetchJson(`/notes/${row.id}`, { signal }))),
        fetchJson(`/ideas/${ideaId}/passages`, { signal }),
    ]);

    const passagesByNoteId = groupByNoteId(passagePayload.passages || []);

    return {
        notes: details.map(detail => ({
            ...detail.note,
            passages: passagesByNoteId[detail.note.id] || [],
        })),
        ideaBookId: (payload.idea && payload.idea.bookId) || null,
    };
};

const loadThoughts = async (bookId, ideaId, signal) => {
    const scope = `?book=${bookId}`;

    const [topicsPayload, ideasPayload, ideaView] = await Promise.all([
        fetchJson(`${TOPICS_PATH}${scope}`, { signal }),
        fetchJson(`${IDEAS_PATH}${scope}`, { signal }),
        loadIdeaView(ideaId, signal),
    ]);

    return {
        topics: topicsPayload.topics || [],
        ideas: ideasPayload.ideas || [],
        notes: ideaView.notes,
        ideaBookId: ideaView.ideaBookId,
    };
};

const EMPTY = Object.freeze({ topics: [], ideas: [], notes: [], ideaBookId: null });

// A topic's passages, fetched when its fan first opens rather than for every
// topic when the view does.
//
// The idea view fetches all of its passages up front because there is one idea.
// The topics field has a card per topic, and asking for every one on entry
// would be a request per card for blooms most readers never open. So this is
// lazy, cached per topic id, and dropped whenever the corpus reloads — a write
// may have changed which notes a topic holds.
const useTopicPassages = (revision) => {
    const [passagesByTopicId, setPassagesByTopicId] = useState({});
    const requested = useRef(new Set());

    useEffect(() => {
        setPassagesByTopicId({});
        requested.current = new Set();
    }, [revision]);

    const loadPassagesFor = useCallback(async (topicId) => {
        // The unfiled bubble's id is the string 'unfiled', and it has no notes
        // of its own. Rejecting anything that is not a real row id here is what
        // lets the field call this on every open without knowing the difference.
        if (!Number.isInteger(topicId) || requested.current.has(topicId)) return;
        requested.current.add(topicId);

        try {
            const payload = await fetchJson(`/topics/${topicId}/passages`);
            setPassagesByTopicId(previous => ({ ...previous, [topicId]: payload.passages || [] }));
        } catch (err) {
            // Deliberately quiet, and the one place on this page that is.
            // The fan is correct without its passages — the bloom is simply
            // empty, exactly as it is for a note anchored to nothing — so an
            // error banner over a page that is still right would be the louder
            // wrong answer. Forgetting the request lets the next open retry.
            requested.current.delete(topicId);
        }
    }, []);

    return { passagesByTopicId, loadPassagesFor };
};

/**
 * @param bookId the book in scope, or null while it is still being resolved
 * @param ideaId the idea whose notes to load, or null in the topics view
 */
const useThoughtsData = (bookId = null, ideaId = null) => {
    const [data, setData] = useState(EMPTY);
    const [isLoading, setIsLoading] = useState(true);
    // Which question `data` is an answer TO, rather than whether a request is in
    // flight. A refetch after a save holds the same book's rows the whole time,
    // and anything reading `isLoading` to decide whether the corpus is known
    // would call it unknown once per write.
    //
    // Both halves of the question are kept together, in one value, because
    // `data` answers them together: the book decides the topic and idea lists,
    // and the idea decides the notes and `ideaBookId`. Held apart, a reader
    // could take `ideaBookId` from a load the current `ideaId` never asked for
    // — which is exactly what an `?idea=` dropped by a book change leaves
    // behind. Pairing them here means there is nowhere to read one without the
    // other, rather than a guard at each call site that has to remember to.
    const [answers, setAnswers] = useState({ bookId: null, ideaId: null });
    const [error, setError] = useState('');
    const [actionError, setActionError] = useState('');
    // True when a note save was refused for an expired login, which the page
    // answers with a way to log in again.
    const [needsLogin, setNeedsLogin] = useState(false);
    const [revision, setRevision] = useState(0);
    const { passagesByTopicId, loadPassagesFor } = useTopicPassages(revision);

    useEffect(() => {
        // Nothing to ask for until the scope is known — see useBookScope's
        // `isResolving`. Staying in the loading state rather than fetching an
        // unscoped list is what stops the page asking twice on every entry.
        if (bookId === null) return undefined;

        const controller = new AbortController();
        setIsLoading(true);

        loadThoughts(bookId, ideaId, controller.signal)
            .then(loaded => {
                setData(loaded);
                setError('');
                setAnswers({ bookId, ideaId });
            })
            .catch(err => {
                if (err.name === 'AbortError') return;
                setData(EMPTY);
                setError(err.message);
                // Answered too: a book that failed is a book this hook has
                // finished answering for, and a reader left waiting on an
                // answer that is never coming is the worse of the two.
                setAnswers({ bookId, ideaId });
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setIsLoading(false);
                }
            });

        return () => controller.abort();
    }, [bookId, ideaId, revision]);

    // Every single-request mutation is the same shape: run it, surface any
    // failure as a message the page can show, and on success bump the revision
    // so the whole picture reloads rather than being patched by hand.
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

    const createTopic = useCallback((body = {}) => run(
        () => fetchJson(TOPICS_PATH, { method: 'POST', body }).then(payload => payload.topic)
    ), [run]);

    const createIdea = useCallback((body = {}) => run(
        () => fetchJson(IDEAS_PATH, { method: 'POST', body }).then(payload => payload.idea)
    ), [run]);

    const updateTopic = useCallback((topicId, changes) => run(
        () => fetchJson(`/topics/${topicId}`, { method: 'PATCH', body: changes })
            .then(payload => payload.topic)
    ), [run]);

    const updateIdea = useCallback((updatedIdeaId, changes) => run(
        () => fetchJson(`/ideas/${updatedIdeaId}`, { method: 'PATCH', body: changes })
            .then(payload => payload.idea)
    ), [run]);

    const updateNote = useCallback((noteId, changes) => run(
        () => fetchJson(`/notes/${noteId}`, { method: 'PATCH', body: changes })
            .then(payload => payload.note),
        err => {
            setActionError(saveNoteError(err));
            setNeedsLogin(err.status === 401);
        }
    ), [run]);

    const removeTopic = useCallback((topicId) => run(
        () => fetchJson(`/topics/${topicId}`, { method: 'DELETE' }).then(() => true)
    ), [run]);

    const removeIdea = useCallback((removedIdeaId) => run(
        () => fetchJson(`/ideas/${removedIdeaId}`, { method: 'DELETE' }).then(() => true)
    ), [run]);

    const removeNote = useCallback((noteId) => run(
        () => fetchJson(`/notes/${noteId}`, { method: 'DELETE' }).then(() => true)
    ), [run]);

    /**
     * The panel's Link action: evaluateLink's pairs, written.
     *
     * Not built on `run`, and that is the whole point of it being here. The
     * writes are sequential and independent, so a failure half way through is
     * not a failed operation to be reported and forgotten — the links already
     * written are real, they are in the database, and the page must reload to
     * show them even though the reader is also being shown an error. `run`'s
     * all-or-nothing shape (error, no revision bump) would leave the canvas
     * denying edges that exist.
     *
     * Sequential rather than parallel because two selected notes can share an
     * idea and the writes are full-set replacements: interleaved reads would
     * each miss what the other added.
     *
     * @returns how many sets were rewritten, or null if the run stopped early
     */
    const linkPairs = useCallback(async (pairs) => {
        const grouped = groupPairs(pairs);
        if (grouped.error) {
            setActionError(grouped.error);
            setNeedsLogin(false);
            return null;
        }

        const { groups } = grouped;
        let done = 0;
        let written = 0;
        let failure = null;

        for (const group of groups) {
            let title = null;
            try {
                const set = await readSet(group);
                title = set.title;
                if (await writeSet(group, set.ids)) {
                    written += 1;
                }
                done += 1;
            } catch (err) {
                failure = linkFailureMessage(group, title, done, groups.length, err);
                break;
            }
        }

        if (written > 0) {
            setRevision(previous => previous + 1);
        }
        setActionError(failure || '');
        setNeedsLogin(false);

        return failure === null ? written : null;
    }, []);

    const dismissActionError = useCallback(() => {
        setActionError('');
        setNeedsLogin(false);
    }, []);

    return {
        topics: data.topics,
        ideas: data.ideas,
        notes: data.notes,
        // Only ever the OPEN idea's book. `data` still holds the last load's
        // answer while the next one is in flight, and after a book change that
        // answer is about an idea the URL no longer names — reported as the
        // current one, it would send the page back to the book the reader just
        // left. Unknown until the two agree is the honest answer.
        ideaBookId: answers.ideaId === ideaId ? data.ideaBookId : null,
        isLoading,
        // The book half alone: the topic and idea lists do not change when an
        // idea opens, so a corpus read off them is still current.
        settledBookId: answers.bookId,
        error,
        actionError,
        needsLogin,
        dismissActionError,
        revision,
        createTopic,
        createIdea,
        updateTopic,
        updateIdea,
        updateNote,
        removeTopic,
        removeIdea,
        removeNote,
        linkPairs,
        passagesByTopicId,
        loadPassagesFor,
    };
};

export default useThoughtsData;
