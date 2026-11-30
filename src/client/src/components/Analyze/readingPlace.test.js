import {
    pickAnchor,
    anchorDelta,
    loadReadingPlace,
    saveReadingPlace,
    rememberPlace,
    recallPlace,
    resetPlaces,
} from './readingPlace';

const KEY = 'analyze.readingPlace.v1';

const memoryStorage = (initial = {}) => {
    const data = { ...initial };
    return {
        data,
        getItem: k => (k in data ? data[k] : null),
        setItem: (k, v) => { data[k] = String(v); },
        removeItem: k => { delete data[k]; },
    };
};

const throwingStorage = () => ({
    getItem: () => { throw new Error('denied'); },
    setItem: () => { throw new Error('denied'); },
    removeItem: () => { throw new Error('denied'); },
});

const place = { chapterKey: '1.1', anchorId: 7, offset: 12, y: 300 };

describe('pickAnchor', () => {
    it('returns the first row whose bottom is below the top edge, with its offset', () => {
        const rows = [
            { id: 1, top: -50, bottom: -10 },
            { id: 2, top: -10, bottom: 30 },
            { id: 3, top: 30, bottom: 70 },
        ];
        expect(pickAnchor(rows, 0)).toEqual({ id: 2, offset: -10 });
    });

    it('measures the offset from a non-zero top edge', () => {
        const rows = [{ id: 5, top: 100, bottom: 140 }];
        expect(pickAnchor(rows, 60)).toEqual({ id: 5, offset: 40 });
    });

    it('skips a row whose bottom equals the top edge', () => {
        const rows = [
            { id: 1, top: -40, bottom: 0 },
            { id: 2, top: 0, bottom: 40 },
        ];
        expect(pickAnchor(rows, 0)).toEqual({ id: 2, offset: 0 });
    });

    it('returns null with no rows', () => {
        expect(pickAnchor([], 0)).toBeNull();
    });

    it('returns null when every row has zero height (no layout)', () => {
        const rows = [
            { id: 1, top: 0, bottom: 0 },
            { id: 2, top: 0, bottom: 0 },
        ];
        expect(pickAnchor(rows, 0)).toBeNull();
    });

    it('returns null when every row is above the top edge', () => {
        expect(pickAnchor([{ id: 1, top: -80, bottom: -40 }], 0)).toBeNull();
    });
});

describe('anchorDelta', () => {
    it('is how far to scroll so the row sits at the offset again', () => {
        expect(anchorDelta(250, 0, 10)).toBe(240);
        expect(anchorDelta(250, 60, 10)).toBe(180);
        expect(anchorDelta(-20, 0, 10)).toBe(-30);
    });
});

describe('loadReadingPlace / saveReadingPlace', () => {
    it('round-trips a place for the same panel and chapter', () => {
        const storage = memoryStorage();
        saveReadingPlace(storage, 'passage', place);
        expect(loadReadingPlace(storage, 'passage', '1.1')).toEqual(place);
    });

    it('returns null for another chapter', () => {
        const storage = memoryStorage();
        saveReadingPlace(storage, 'passage', place);
        expect(loadReadingPlace(storage, 'passage', '1.2')).toBeNull();
    });

    it('returns null for a panel with no entry', () => {
        const storage = memoryStorage();
        saveReadingPlace(storage, 'passage', place);
        expect(loadReadingPlace(storage, 'compare', '1.1')).toBeNull();
    });

    it('returns null for bad JSON', () => {
        const storage = memoryStorage({ [KEY]: '{not json' });
        expect(loadReadingPlace(storage, 'passage', '1.1')).toBeNull();
    });

    it('returns null when storage throws', () => {
        expect(loadReadingPlace(throwingStorage(), 'passage', '1.1')).toBeNull();
    });

    it('does not throw when saving to throwing storage', () => {
        expect(() => saveReadingPlace(throwingStorage(), 'passage', place)).not.toThrow();
        expect(() => saveReadingPlace(throwingStorage(), 'passage', null)).not.toThrow();
    });

    it('keeps one entry per panel under the versioned key', () => {
        const storage = memoryStorage();
        const other = { ...place, chapterKey: '40.5', anchorId: 9 };
        saveReadingPlace(storage, 'passage', place);
        saveReadingPlace(storage, 'compare', other);
        expect(JSON.parse(storage.data[KEY])).toEqual({ passage: place, compare: other });
    });

    it('saving null removes only that panel entry', () => {
        const storage = memoryStorage();
        saveReadingPlace(storage, 'passage', place);
        saveReadingPlace(storage, 'compare', place);
        saveReadingPlace(storage, 'passage', null);
        expect(JSON.parse(storage.data[KEY])).toEqual({ compare: place });
    });

    it('replaces unreadable stored JSON when saving', () => {
        const storage = memoryStorage({ [KEY]: '{not json' });
        saveReadingPlace(storage, 'passage', place);
        expect(loadReadingPlace(storage, 'passage', '1.1')).toEqual(place);
    });
});

describe('rememberPlace / recallPlace / resetPlaces', () => {
    beforeEach(resetPlaces);

    it('recalls what was remembered for that panel and chapter', () => {
        rememberPlace('passage', '1.1', place);
        expect(recallPlace('passage', '1.1')).toEqual(place);
        expect(recallPlace('passage', '1.2')).toBeNull();
        expect(recallPlace('compare', '1.1')).toBeNull();
    });

    it('recalls nothing after reset', () => {
        rememberPlace('passage', '1.1', place);
        resetPlaces();
        expect(recallPlace('passage', '1.1')).toBeNull();
    });
});
