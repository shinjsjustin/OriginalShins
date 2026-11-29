import { PHONE_PANELS, DEFAULT_PHONE_PANEL, nextPhonePanel, parsePhonePanel, phoneStripTitle } from './phonePanel';

describe('phonePanel', () => {
    it('lists panels in desktop left-to-right order', () => {
        expect(PHONE_PANELS).toEqual(['compare', 'primary', 'notes']);
        expect(DEFAULT_PHONE_PANEL).toBe('primary');
    });

    it.each([
        ['primary', 'openNote', 'notes'],
        ['compare', 'noteCreated', 'notes'],
        ['primary', 'addedToNote', 'notes'],
        ['notes', 'addPassage', 'primary'],
        ['compare', 'bogus', 'compare'],
        ['notes', undefined, 'notes'],
    ])('from %s on %s goes to %s', (current, event, expected) => {
        expect(nextPhonePanel(current, event)).toBe(expected);
    });

    it.each([
        ['compare', 'compare'],
        ['notes', 'notes'],
        ['primary', 'primary'],
        ['bogus', 'primary'],
        ['', 'primary'],
        [null, 'primary'],
    ])('parses %s as %s', (value, expected) => {
        expect(parsePhonePanel(value)).toBe(expected);
    });

    describe('phoneStripTitle', () => {
        const books = [
            { id: 1, name: 'Genesis' },
            { id: 40, name: 'Matthew' },
        ];
        const primary = { bookId: 1, chapter: 3 };
        const compare = { bookId: 40, chapter: 5 };

        it.each([
            ['compare', 'compare', 'Matthew 5'],
            ['compare', 'scrolls', 'Jonah study'],
            ['primary', 'compare', 'Genesis 3'],
            ['primary', 'scrolls', 'Genesis 3'],
            ['notes', 'compare', 'Genesis 3 notes'],
            ['notes', 'scrolls', 'Genesis 3 notes'],
        ])('on %s with side %s reads %s', (panel, side, expected) => {
            expect(phoneStripTitle(books, panel, side, primary, compare, 'Jonah study')).toBe(expected);
        });
    });
});
