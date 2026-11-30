// The verse a reader was on, so a panel can put it back where it was.
// Pure: no React and no DOM queries; callers pass in measured rows and storage.
const STORAGE_KEY = 'analyze.readingPlace.v1';

// rows: [{ id, top, bottom }] in page order. The anchor is the first row still
// showing below the top edge; no rows or no layout (zero heights) means none.
export const pickAnchor = (rows, topEdge) => {
    const hasLayout = rows.some(row => row.bottom > row.top);
    if (!hasLayout) return null;
    const row = rows.find(r => r.bottom > topEdge);
    return row ? { id: row.id, offset: row.top - topEdge } : null;
};

// Pixels to scroll so the row's top sits `offset` below the top edge again.
export const anchorDelta = (rowTop, topEdge, offset) => rowTop - topEdge - offset;

const readAll = storage => {
    try {
        const parsed = JSON.parse(storage.getItem(STORAGE_KEY));
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
};

export const loadReadingPlace = (storage, panel, chapterKey) => {
    const entry = readAll(storage)[panel];
    return entry && entry.chapterKey === chapterKey ? entry : null;
};

export const saveReadingPlace = (storage, panel, place) => {
    try {
        const { [panel]: _dropped, ...rest } = readAll(storage);
        storage.setItem(STORAGE_KEY, JSON.stringify(place ? { ...rest, [panel]: place } : rest));
    } catch {
        // Storage can be full or blocked; losing a reading place is harmless.
    }
};

// This session only, per panel and chapter.
const places = new Map();
const placeKey = (panel, chapterKey) => `${panel}:${chapterKey}`;

export const rememberPlace = (panel, chapterKey, place) => {
    places.set(placeKey(panel, chapterKey), place);
};

export const recallPlace = (panel, chapterKey) => places.get(placeKey(panel, chapterKey)) ?? null;

export const resetPlaces = () => places.clear();
