import { useLayoutEffect, useRef } from 'react';
import {
    pickAnchor,
    anchorDelta,
    rememberPlace,
    recallPlace,
    loadReadingPlace,
    saveReadingPlace,
} from './readingPlace';

const MOVE_TOLERANCE_PX = 1;
const PHONE_STRIP_SELECTOR = '.analyze-phone-strip';

// Keeps a panel on the row it was reading, in the window (phone) or in a
// scrolling box (desktop, scrollerRef). The place is the anchor row plus the
// pixel y, so a chapter whose rows have no layout yet still comes back.
export default function useReadingPlace({
    panel,
    chapterKey,
    isActive,
    scrollerRef,
    contentRef,
    anchorAttr,
    persist,
    skipStored,
}) {
    const anchorRef = useRef(null);
    const didRestoreRef = useRef(false);
    const justRestoredRef = useRef(false);
    const latest = useRef({});
    latest.current = { persist, skipStored, scrollerRef, contentRef, anchorAttr };

    const topEdge = () => {
        const scroller = latest.current.scrollerRef?.current;
        if (scroller) return scroller.getBoundingClientRect().top;
        const strip = document.querySelector(PHONE_STRIP_SELECTOR);
        return strip ? strip.getBoundingClientRect().bottom : 0;
    };

    const scrollPosition = () => {
        const scroller = latest.current.scrollerRef?.current;
        return scroller ? scroller.scrollTop : window.scrollY;
    };

    const scrollToY = y => {
        const scroller = latest.current.scrollerRef?.current;
        if (scroller) scroller.scrollTop = y;
        else window.scrollTo(0, y);
    };

    const findRow = id => {
        const { contentRef: content, anchorAttr: attr } = latest.current;
        const row = content.current
            ? Array.from(content.current.querySelectorAll(`[${attr}]`)).find(r => r.getAttribute(attr) === id)
            : null;
        const rect = row?.getBoundingClientRect();
        return rect && rect.bottom > rect.top ? rect : null;
    };

    const measureRows = () => {
        const { contentRef: content, anchorAttr: attr } = latest.current;
        if (!content.current) return [];
        return Array.from(content.current.querySelectorAll(`[${attr}]`)).map(row => {
            const { top, bottom } = row.getBoundingClientRect();
            return { id: row.getAttribute(attr), top, bottom };
        });
    };

    const restore = () => {
        let place = recallPlace(panel, chapterKey);
        if (!place && persist && !skipStored) place = loadReadingPlace(localStorage, panel, chapterKey);
        const rect = place?.id != null ? findRow(place.id) : null;
        if (rect) {
            scrollToY(scrollPosition() + anchorDelta(rect.top, topEdge(), place.offset));
        } else {
            scrollToY(place ? place.y : 0);
        }
        anchorRef.current = place && place.id != null ? { id: place.id, offset: place.offset } : null;
    };

    const realign = () => {
        const anchor = anchorRef.current;
        const rect = anchor && findRow(anchor.id);
        if (!rect) return;
        const delta = anchorDelta(rect.top, topEdge(), anchor.offset);
        if (Math.abs(delta) > MOVE_TOLERANCE_PX) scrollToY(scrollPosition() + delta);
    };
    const realignRef = useRef(realign);
    realignRef.current = realign;

    useLayoutEffect(() => {
        didRestoreRef.current = false;
        if (!isActive) return;
        restore();
        didRestoreRef.current = true;
        justRestoredRef.current = true;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [panel, chapterKey, isActive]);

    useLayoutEffect(() => {
        if (!isActive) return undefined;
        const target = scrollerRef?.current ?? window;
        const record = () => {
            if (!didRestoreRef.current) return;
            const anchor = pickAnchor(measureRows(), topEdge());
            const y = scrollPosition();
            anchorRef.current = anchor;
            const place = { chapterKey, id: anchor ? anchor.id : null, offset: anchor ? anchor.offset : 0, y };
            rememberPlace(panel, chapterKey, place);
            if (latest.current.persist) saveReadingPlace(localStorage, panel, y > 0 ? place : null);
        };
        target.addEventListener('scroll', record, { passive: true });
        return () => target.removeEventListener('scroll', record);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [panel, chapterKey, isActive]);

    // After every render: loading content in or out can shift the anchor row.
    useLayoutEffect(() => {
        if (justRestoredRef.current) {
            justRestoredRef.current = false;
            return;
        }
        if (isActive && didRestoreRef.current) realign();
    });

    useLayoutEffect(() => {
        const content = contentRef.current;
        if (!isActive || !content || typeof ResizeObserver === 'undefined') return undefined;
        const observer = new ResizeObserver(() => {
            if (didRestoreRef.current) realignRef.current();
        });
        observer.observe(content);
        return () => observer.disconnect();
    }, [isActive, contentRef]);
}
