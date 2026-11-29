import { describePosition } from './navigation';

// Desktop left-to-right order.
export const PHONE_PANELS = ['compare', 'primary', 'notes'];
export const DEFAULT_PHONE_PANEL = 'primary';

const PANEL_FOR_EVENT = {
    openNote: 'notes',
    noteCreated: 'notes',
    addedToNote: 'notes',
    addPassage: 'primary',
};

export function nextPhonePanel(current, event) {
    return PANEL_FOR_EVENT[event] ?? current;
}

export const parsePhonePanel = value => (
    PHONE_PANELS.includes(value) ? value : DEFAULT_PHONE_PANEL
);

// The strip is the phone's only panel title. Scrolls shows in the Compare slot,
// so there it names the scroll rather than a passage.
export const phoneStripTitle = (books, panel, side, primary, compare, scrollsTitle) => {
    if (panel === 'compare') {
        return side === 'scrolls' ? scrollsTitle : describePosition(books, compare);
    }
    const passage = describePosition(books, primary);
    return panel === 'notes' ? `${passage} notes` : passage;
};
