import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { fetchJson } from '../../config/api';
import { formatPosition } from './navigation';
import { PRIMARY_PARAM } from './panelParams';

// Logs chapters the reader is reading without having moved to them: one the page
// restored, reloaded or was returned to. Moves are logged by the location save;
// this never touches the location, which another device may have moved on.

const READING_DAYS_PATH = '/user/reading-days';
const LAST_SHOWN_KEY = 'analyze.lastShownChapter';
// visibilitychange and focus fire together on one return.
const REPEAT_WINDOW_MS = 5000;

// Storage can be denied outright; losing this memory only costs one log.
const readLastShown = () => {
    try {
        return sessionStorage.getItem(LAST_SHOWN_KEY);
    } catch {
        return null;
    }
};

const writeLastShown = (chapterKey) => {
    try {
        sessionStorage.setItem(LAST_SHOWN_KEY, chapterKey);
    } catch {
        // Nothing to do: see readLastShown.
    }
};

/**
 * `position` is the centre chapter, `restored` the saved chapter the page was
 * sent back to (or null), and `isPaused` holds everything while the page is not
 * yet showing a real chapter.
 */
const useReadingDay = ({ position, restored, isPaused }) => {
    const { bookId, chapter } = position;
    const chapterKey = formatPosition(position);
    const restoredKey = restored ? formatPosition(restored) : null;

    // Read at mount, before this page overwrites it. Only a URL that names the
    // chapter can be a reload of it.
    const [searchParams] = useSearchParams();
    const [reloadedKey] = useState(
        () => (searchParams.has(PRIMARY_PARAM) ? readLastShown() : null)
    );

    // The latest post. `at` stays Infinity while it is in flight, so the second
    // of two simultaneous events is skipped too.
    const lastPostRef = useRef(null);
    const post = useCallback((position) => {
        const key = formatPosition(position);
        const last = lastPostRef.current;
        if (last && last.key === key && Date.now() - last.at < REPEAT_WINDOW_MS) return;

        const attempt = { key, at: Infinity };
        lastPostRef.current = attempt;
        fetchJson(READING_DAYS_PATH, { method: 'POST', body: position })
            .then(() => {
                attempt.at = Date.now();
            })
            .catch(() => {
                // Silent: forgetting the attempt lets the next return retry.
                if (lastPostRef.current === attempt) lastPostRef.current = null;
            });
    }, []);

    const hasArrivedRef = useRef(false);
    useEffect(() => {
        if (isPaused) return;

        if (!hasArrivedRef.current) {
            hasArrivedRef.current = true;
            if (chapterKey === restoredKey || chapterKey === reloadedKey) {
                post({ bookId, chapter });
            }
        }
        writeLastShown(chapterKey);
    }, [isPaused, bookId, chapter, chapterKey, restoredKey, reloadedKey, post]);

    useEffect(() => {
        if (isPaused) return undefined;

        const handleReturn = () => {
            if (document.visibilityState === 'visible') post({ bookId, chapter });
        };
        document.addEventListener('visibilitychange', handleReturn);
        window.addEventListener('focus', handleReturn);
        return () => {
            document.removeEventListener('visibilitychange', handleReturn);
            window.removeEventListener('focus', handleReturn);
        };
    }, [isPaused, bookId, chapter, post]);
};

export default useReadingDay;
