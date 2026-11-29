import { useLayoutEffect } from 'react';
import { rememberScroll, recallScroll } from './pageScroll';

// On a phone the window scrolls, so each panel keeps its own place in it.
// The listener lives in a layout effect so it is removed before a hidden panel
// shrinks the page, which would otherwise record the clamped scroll as its own.
export default function usePageScroll(key, isActive) {
    useLayoutEffect(() => {
        if (!isActive) return undefined;
        const record = () => rememberScroll(key, window.scrollY);
        window.addEventListener('scroll', record, { passive: true });
        return () => window.removeEventListener('scroll', record);
    }, [key, isActive]);

    useLayoutEffect(() => {
        if (isActive) window.scrollTo(0, recallScroll(key));
    }, [key, isActive]);
}
