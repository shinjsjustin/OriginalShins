import { renderHook } from '@testing-library/react';
import usePageScroll from './usePageScroll';
import { rememberScroll, recallScroll, resetPageScroll } from './pageScroll';

describe('usePageScroll', () => {
    beforeEach(() => {
        resetPageScroll();
        window.scrollTo = jest.fn();
        window.scrollY = 0;
    });

    const scrollTo = y => {
        window.scrollY = y;
        window.dispatchEvent(new Event('scroll'));
    };

    const setup = props => renderHook(p => usePageScroll(p.key_, p.active), { initialProps: props });

    test('records window.scrollY under its key while active', () => {
        setup({ key_: 'a', active: true });
        scrollTo(250);
        expect(recallScroll('a')).toBe(250);
    });

    test('does not record a scroll after deactivation', () => {
        const hook = setup({ key_: 'a', active: true });
        scrollTo(100);
        hook.rerender({ key_: 'a', active: false });
        scrollTo(900);
        expect(recallScroll('a')).toBe(100);
    });

    test('never records while inactive', () => {
        setup({ key_: 'a', active: false });
        scrollTo(70);
        expect(recallScroll('a')).toBe(0);
    });

    test('scrolls to the recalled y when it becomes active', () => {
        rememberScroll('a', 330);
        const hook = setup({ key_: 'a', active: false });
        expect(window.scrollTo).not.toHaveBeenCalled();
        hook.rerender({ key_: 'a', active: true });
        expect(window.scrollTo).toHaveBeenLastCalledWith(0, 330);
    });

    test('scrolls to the new key place when the key changes, and records under it', () => {
        rememberScroll('b', 55);
        const hook = setup({ key_: 'a', active: true });
        hook.rerender({ key_: 'b', active: true });
        expect(window.scrollTo).toHaveBeenLastCalledWith(0, 55);
        scrollTo(60);
        expect(recallScroll('b')).toBe(60);
        expect(recallScroll('a')).toBe(0);
    });

    test('removes its listener on unmount', () => {
        const hook = setup({ key_: 'a', active: true });
        hook.unmount();
        scrollTo(500);
        expect(recallScroll('a')).toBe(0);
    });
});
