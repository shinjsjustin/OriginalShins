import { rememberScroll, recallScroll, resetPageScroll } from './pageScroll';

describe('pageScroll', () => {
    beforeEach(() => resetPageScroll());

    test('recalls 0 for a key never seen', () => {
        expect(recallScroll('Passage:1.1')).toBe(0);
    });

    test('recalls the last y remembered per key', () => {
        rememberScroll('Passage:1.1', 120);
        rememberScroll('Notes:1.1', 40);
        rememberScroll('Passage:1.1', 300);
        expect(recallScroll('Passage:1.1')).toBe(300);
        expect(recallScroll('Notes:1.1')).toBe(40);
    });

    test('resetPageScroll forgets every key', () => {
        rememberScroll('Passage:1.1', 120);
        resetPageScroll();
        expect(recallScroll('Passage:1.1')).toBe(0);
    });
});
