// In-memory limit on failed logins per address. A slot is taken before the
// password is checked, so guesses sent in parallel cannot pass the limit.
const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60 * 1000;

const createLoginLimiter = ({ now = Date.now, attempts = new Map() } = {}) => {
    let lastSweep = now();

    const recent = (address, time) =>
        (attempts.get(address) || []).filter((slot) => time - slot.at < WINDOW_MS);

    const store = (address, slots) => {
        if (slots.length === 0) attempts.delete(address);
        else attempts.set(address, slots);
    };

    // Once a window, forget the addresses that never came back.
    const sweep = (time) => {
        if (time - lastSweep < WINDOW_MS) return;
        lastSweep = time;
        for (const address of [...attempts.keys()]) store(address, recent(address, time));
    };

    // Returns { release } for an allowed attempt, or { retryAfter } in seconds.
    const take = (address) => {
        const time = now();
        sweep(time);

        const slots = recent(address, time);
        if (slots.length >= MAX_FAILURES) {
            return { retryAfter: Math.ceil((slots[0].at + WINDOW_MS - time) / 1000) };
        }

        const slot = { at: time };
        store(address, [...slots, slot]);
        const release = () => store(address, recent(address, now()).filter((s) => s !== slot));
        return { release };
    };

    return { take };
};

module.exports = { createLoginLimiter };
