import { renderHook } from '@testing-library/react';
import useReadingPlace from './useReadingPlace';
import { resetPlaces, rememberPlace, saveReadingPlace, loadReadingPlace } from './readingPlace';

const STRIP_BOTTOM = 50;
const rects = new Map();
const setRect = (el, top, bottom) => rects.set(el, { top, bottom });

// Rows 40px tall, first one at `firstTop`.
const layOut = (rows, firstTop) =>
    rows.forEach((row, i) => setRect(row, firstTop + i * 40, firstTop + i * 40 + 40));

describe('useReadingPlace', () => {
    let content;
    let rows;
    let box;

    beforeEach(() => {
        resetPlaces();
        localStorage.clear();
        rects.clear();
        document.body.innerHTML = '';
        window.scrollTo = jest.fn();
        window.scrollY = 0;
        Element.prototype.getBoundingClientRect = function rect() {
            const r = rects.get(this) || { top: 0, bottom: 0 };
            return { ...r, left: 0, right: 0, width: 0, height: r.bottom - r.top };
        };
        const strip = document.createElement('div');
        strip.className = 'analyze-phone-strip';
        document.body.appendChild(strip);
        setRect(strip, 0, STRIP_BOTTOM);
        content = document.createElement('div');
        box = document.createElement('div');
        box.appendChild(content);
        document.body.appendChild(box);
        rows = [1, 2, 3, 4].map(n => {
            const row = document.createElement('div');
            row.setAttribute('data-verse-index', String(n));
            content.appendChild(row);
            return row;
        });
    });

    const setup = (overrides = {}, initial = {}) =>
        renderHook(p => useReadingPlace(p), {
            initialProps: {
                panel: 'primary',
                chapterKey: '1.1',
                isActive: true,
                scrollerRef: null,
                contentRef: { current: content },
                anchorAttr: 'data-verse-index',
                persist: false,
                skipStored: false,
                ...initial,
                ...overrides,
            },
        });

    const scrollWindowTo = y => {
        window.scrollY = y;
        window.dispatchEvent(new Event('scroll'));
    };

    test('restores a remembered place by its anchor row, below the phone strip', () => {
        rememberPlace('primary', '1.1', { chapterKey: '1.1', id: '3', offset: 10, y: 999 });
        layOut(rows, 0); // row 3 top = 80; wants 50 + 10 = 60
        window.scrollY = 100;
        setup();
        expect(window.scrollTo).toHaveBeenCalledWith(0, 120);
    });

    test('restores by pixel y when the row has no layout', () => {
        rememberPlace('primary', '1.1', { chapterKey: '1.1', id: '3', offset: 10, y: 420 });
        setup();
        expect(window.scrollTo).toHaveBeenCalledWith(0, 420);
    });

    test('restores a box scroller by scrollTop, edge at the box top', () => {
        const scroller = { current: box };
        setRect(box, 100, 600);
        layOut(rows, 100);
        box.scrollTop = 0;
        rememberPlace('primary', '1.1', { chapterKey: '1.1', id: '2', offset: 5, y: 0 });
        setup({}, { scrollerRef: scroller });
        // row 2 top = 140; wants 105 -> scroll by 35
        expect(box.scrollTop).toBe(35);
        expect(window.scrollTo).not.toHaveBeenCalled();
    });

    test('opens at the top for a chapter with no place', () => {
        window.scrollY = 300;
        setup();
        expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
    });

    test('restores a stored place when persisting, and ignores it when skipStored', () => {
        saveReadingPlace(localStorage, 'primary', { chapterKey: '1.1', id: null, offset: 0, y: 275 });
        setup({}, { persist: true, skipStored: true });
        expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);
        window.scrollTo.mockClear();
        setup({}, { persist: true });
        expect(window.scrollTo).toHaveBeenCalledWith(0, 275);
    });

    test('does not read storage when persist is off', () => {
        saveReadingPlace(localStorage, 'primary', { chapterKey: '1.1', id: null, offset: 0, y: 275 });
        setup();
        expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);
    });

    test('records the anchor on scroll and persists it only when asked', () => {
        layOut(rows, -70); // rows at -70, -30, 10, 50: first below edge 50 is row 2? bottom>50 -> row 4 (50..90)
        setup({}, { persist: true });
        scrollWindowTo(200);
        expect(loadReadingPlace(localStorage, 'primary', '1.1')).toEqual({
            chapterKey: '1.1', id: '4', offset: 0, y: 200,
        });
    });

    test('does not persist when persist is off', () => {
        layOut(rows, 0);
        setup();
        scrollWindowTo(200);
        expect(loadReadingPlace(localStorage, 'primary', '1.1')).toBeNull();
    });

    test('clears the stored place when scrolled to the top', () => {
        saveReadingPlace(localStorage, 'primary', { chapterKey: '1.1', id: null, offset: 0, y: 275 });
        layOut(rows, 60);
        setup({}, { persist: true, skipStored: true });
        scrollWindowTo(0);
        expect(loadReadingPlace(localStorage, 'primary', '1.1')).toBeNull();
    });

    test('never saves before its restore: a stored place survives mount', () => {
        saveReadingPlace(localStorage, 'primary', { chapterKey: '1.1', id: null, offset: 0, y: 275 });
        setup({}, { persist: true });
        expect(loadReadingPlace(localStorage, 'primary', '1.1')).toMatchObject({ y: 275 });
    });

    test('re-aligns when the anchor row moves without a scroll', () => {
        rememberPlace('primary', '1.1', { chapterKey: '1.1', id: '2', offset: 0, y: 0 });
        layOut(rows, 10); // row 2 top = 50 = edge: aligned
        const hook = setup();
        window.scrollTo.mockClear();
        layOut(rows, 40); // row 2 top 80: moved 30 down
        window.scrollY = 100;
        hook.rerender({ panel: 'primary', chapterKey: '1.1', isActive: true, scrollerRef: null,
            contentRef: { current: content }, anchorAttr: 'data-verse-index',
            persist: false, skipStored: false });
        expect(window.scrollTo).toHaveBeenCalledWith(0, 130);
    });

    test('ignores a move of 1px or less', () => {
        rememberPlace('primary', '1.1', { chapterKey: '1.1', id: '2', offset: 0, y: 0 });
        layOut(rows, 10);
        const hook = setup();
        window.scrollTo.mockClear();
        layOut(rows, 11);
        hook.rerender({ panel: 'primary', chapterKey: '1.1', isActive: true, scrollerRef: null,
            contentRef: { current: content }, anchorAttr: 'data-verse-index',
            persist: false, skipStored: false });
        expect(window.scrollTo).not.toHaveBeenCalled();
    });

    test('stops recording once inactive', () => {
        layOut(rows, 0);
        const props = { panel: 'primary', chapterKey: '1.1', scrollerRef: null,
            contentRef: { current: content }, anchorAttr: 'data-verse-index',
            persist: true, skipStored: true };
        const hook = setup({}, { persist: true, skipStored: true });
        scrollWindowTo(100);
        hook.rerender({ ...props, isActive: false });
        scrollWindowTo(900);
        expect(loadReadingPlace(localStorage, 'primary', '1.1').y).toBe(100);
    });
});
