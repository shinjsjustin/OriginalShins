import { parseLeftPanel, scrollsPanelView, scrollsStripTitle } from './leftPanel';

describe('scrollsStripTitle', () => {
    const covering = { id: 3, title: 'Covering study' };
    const scrolls = [{ id: 8, title: 'Picked study' }, { id: 9, title: 'Other' }];

    it('names the covering scroll', () => {
        expect(scrollsStripTitle({ kind: 'scroll', id: 3, isCovering: true }, covering, scrolls)).toBe('Covering study');
    });

    it('names a picked scroll from the list', () => {
        expect(scrollsStripTitle({ kind: 'scroll', id: 8 }, covering, scrolls)).toBe('Picked study');
    });

    it('prefers the covering scroll when ids match', () => {
        expect(scrollsStripTitle({ kind: 'scroll', id: 3 }, covering, [{ id: 3, title: 'Stale' }])).toBe('Covering study');
    });

    it.each([
        ['while listing', { kind: 'browse' }, covering, scrolls],
        ['when the id is unknown', { kind: 'scroll', id: 99 }, null, scrolls],
        ['when nothing has loaded', { kind: 'scroll', id: 8 }, null, null],
    ])('reads Scrolls %s', (_label, view, cover, list) => {
        expect(scrollsStripTitle(view, cover, list)).toBe('Scrolls');
    });
});

test.each([
    ['scrolls', 'scrolls'],
    ['compare', 'compare'],
    ['Scrolls', 'compare'],
    ['', 'compare'],
    [null, 'compare'],
    [undefined, 'compare'],
])('parseLeftPanel(%p) is %p', (value, expected) => {
    expect(parseLeftPanel(value)).toBe(expected);
});

test('browse pick shows the list even when a scroll covers the chapter', () => {
    expect(scrollsPanelView('browse', { id: 3 })).toEqual({ kind: 'browse' });
});

test('a picked id wins over the covering scroll', () => {
    expect(scrollsPanelView(8, { id: 3 })).toEqual({ kind: 'scroll', id: 8 });
});

test('no pick shows the covering scroll, marked as covering', () => {
    expect(scrollsPanelView(null, { id: 3 })).toEqual({ kind: 'scroll', id: 3, isCovering: true });
});

test('no pick and no covering scroll shows the list', () => {
    expect(scrollsPanelView(null, null)).toEqual({ kind: 'browse' });
});
