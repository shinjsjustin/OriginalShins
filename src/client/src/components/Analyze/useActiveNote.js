import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchJson } from '../../config/api';
import { readNoteDraft } from '../../config/noteDrafts';

// ISO stamps sort as strings.
const isNewerCopy = (copy, other) =>
    copy !== null && copy.id === other.id && copy.updatedAt > other.updatedAt;

// Resolves which note the editor is showing.
//
// The obvious implementation — look the id up in the chapter's lists — closes
// the editor the moment the left panel navigates away, because a note anchored
// only in Genesis 1 is simply not in Genesis 2's payload. That breaks the one
// workflow references exist for: open a note, move to the next chapter, and
// anchor it there as well.
//
// So the last resolved copy is retained. The lists win whenever they hold the
// note, unless the retained copy is newer: a save's response arrives before the
// list refetch does. The retained copy also stands in while the reader is
// looking at a chapter the note does not touch.
const useActiveNote = (activeNoteId, notes, unreferenced) => {
    const [retained, setRetained] = useState(null);

    const fromLists = useMemo(() => {
        if (activeNoteId === null) {
            return null;
        }
        return [...notes, ...unreferenced].find(note => note.id === activeNoteId) || null;
    }, [activeNoteId, notes, unreferenced]);

    useEffect(() => {
        if (fromLists) {
            setRetained(previous => (isNewerCopy(previous, fromLists) ? previous : fromLists));
        }
    }, [fromLists]);

    // Closing the editor drops the retained copy, so reopening a note never
    // shows a version from before the last write.
    useEffect(() => {
        if (activeNoteId === null) {
            setRetained(null);
        }
    }, [activeNoteId]);

    // Seeds the retained copy from a write's response. Creating a note and
    // anchoring one both return the note before the list refetch lands; without
    // this the editor would blink shut and open again in between.
    const retain = useCallback(note => setRetained(note), []);

    // A note with unsaved text must open even when the chapter's lists do not
    // hold it, as when a new login restores it beside another chapter.
    const isUnresolved = activeNoteId !== null && !fromLists
        && (!retained || retained.id !== activeNoteId);

    useEffect(() => {
        if (!isUnresolved || !readNoteDraft(activeNoteId)) return undefined;

        const controller = new AbortController();
        fetchJson(`/notes/${activeNoteId}`, { signal: controller.signal })
            .then(data => setRetained(data.note))
            // The editor stays shut and the draft stays stored.
            .catch(() => {});

        return () => controller.abort();
    }, [isUnresolved, activeNoteId]);

    const activeNote = useMemo(() => {
        if (activeNoteId === null) {
            return null;
        }
        if (fromLists) {
            return isNewerCopy(retained, fromLists) ? retained : fromLists;
        }
        return retained && retained.id === activeNoteId ? retained : null;
    }, [activeNoteId, fromLists, retained]);

    return { activeNote, retain };
};

export default useActiveNote;
