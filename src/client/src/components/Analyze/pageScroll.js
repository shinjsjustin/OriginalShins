// Where the window was scrolled to for each phone panel's chapter, for this
// session only.
const positions = new Map();

export const rememberScroll = (key, y) => {
    positions.set(key, y);
};

export const recallScroll = key => positions.get(key) ?? 0;

export const resetPageScroll = () => positions.clear();
