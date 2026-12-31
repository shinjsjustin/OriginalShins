// Headless screenshots of a phase's changed states.
//   node src/client/scripts/render-shots.js <phase>
// Builds the client against a local fixture API, serves it, drives headless
// Chrome over CDP and writes render-shots/<phase>/<state>-<phone|desktop>.png
// at the repo root. Exits 1 if any state fails.
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');
const { createFixtureApi } = require('./render-fixtures');

const CLIENT_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(CLIENT_DIR, '..', '..');
const DEFAULT_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const VIEWPORTS = {
    phone: { width: 390, height: 844, mobile: true },
    desktop: { width: 1440, height: 900, mobile: false },
};
const WAIT_TIMEOUT_MS = 10000;
const POLL_MS = 50;
const HIT_SETTLE_POLLS = 10;
const SECONDS_PER_DAY = 86400;

// A step with phoneOnly: true is skipped on the desktop viewport.
// Steps: { click: sel } | { type: [sel, text] } | { wait: sel } | { waitText: [sel, text] }
// | { tap: sel } (hit-tests, then a real mouse press at the centre)
// | { hit: sel } (fails unless the element at sel's centre is sel or inside it)
// | { expectValue: [sel, text] } (waits until the field's value contains text)
// | { scrollTo: y | 'bottom' } | { gone: sel } | { expectScrollY: [min, max] }
// | { below: [sel, ref] } (fails unless sel's top is at or below ref's bottom)
// | { noneVisible: sel } | { someVisible: sel } | { tapInView: sel } (taps the first
// match that sits clear of the fixed chrome).
// | { reload: true } (Page.reload, then waits for verses; localStorage is kept)
// | { scrollToVerse: [panel, n] } (verse n's top meets the panel's top edge)
// | { expectTopVerse: [panel, n] } (waits until the first verse crossing the top edge is n);
// panel is 'passage' or 'compare'; the edge is the strip's bottom on a phone, the body's top on desktop.
// phoneOnly steps are skipped on desktop; desktopOnly steps are skipped on a phone.
// A state with viewportOnly: true is shot as the visible viewport at its scroll
// position, so fixed chrome sits where the reader sees it; others are full page.
// Each phase is a table of states; P3 adds its own key.
// The left slot is hidden on a phone until the switcher's Compare is pressed.
const OPEN_LEFT_SLOT_ON_PHONE = { click: '.analyze-switcher-button:first-child', phoneOnly: true };

const PHONE = { phoneOnly: true };
const DESKTOP = { desktopOnly: true };
// Phases whose phone shots must all differ, so a stale or unchanged shot cannot pass.
const DISTINCT_PHONE_SHOTS = new Set(['phone-title']);
const PRIMARY = '.analyze-panel--primary';
const SWITCHER_BUTTONS = ['Compare', 'Passage', 'Notes'].map(
    (label, i) => `.analyze-switcher-button:nth-child(${i + 1})`,
);
const VERSE_NUMBER = (n) => `${PRIMARY} .analyze-verse-number[aria-label="Verse ${n}"]`;
const PHONE_PAGE_URL = '/analyze?l=43.13&r=40.1';
const PHONE_PAGE_READY = [{ waitText: ['.analyze-phone-strip', 'John 13'], ...PHONE }, { wait: VERSE_NUMBER(1) }];
const PHONE_PAGE_AVATAR = { hit: '.profile-icon', ...PHONE };
const TITLE_URL = '/analyze?l=43.13&r=40.1';
const STRIP = '.analyze-phone-strip';
const HEADER = '.analyze-panel-header';
const TOGGLE_COMPARE = '.analyze-left-switch button:first-child';
const TOGGLE_SCROLLS = '.analyze-left-switch button:last-child';
const TITLE_READY = [{ waitText: [STRIP, 'John 13'], ...PHONE }, { wait: VERSE_NUMBER(1) }];
const TITLE_AVATAR = { hit: '.profile-icon', ...PHONE };

const PANEL_SELECTORS = { passage: PRIMARY, compare: '.analyze-panel--side' };
const STICKY_URL = '/analyze?l=43.13&r=40.1';
const STICKY_VERSE = 15;
const STICKY_READY = [{ waitText: [STRIP, 'John 13'], ...PHONE }, { wait: VERSE_NUMBER(1) }];
const SHOW_PASSAGE = { tap: SWITCHER_BUTTONS[1], ...PHONE };
const SCROLL_PASSAGE = { scrollToVerse: ['passage', STICKY_VERSE] };
const EXPECT_PASSAGE_VERSE = { expectTopVerse: ['passage', STICKY_VERSE] };
const WRITE_NOTE = [
    { tapInView: `${PRIMARY} .analyze-verse-number` },
    { tap: '.analyze-selection-button--primary' },
    { wait: '.analyze-panel--notes:not([hidden]) .analyze-editor' },
    { tap: '.analyze-editor-toolbar .analyze-editor-button:nth-child(2)' },
    { type: ['#note-title', 'The teacher washes feet'] },
    { type: ['#note-body', 'Service is the shape of his love.'] },
    { tap: '.analyze-editor-actions .analyze-editor-button--primary' },
    { waitText: ['.analyze-editor-title', 'The teacher washes feet'] },
];

const NOTES_PANEL = '.analyze-panel--notes:not([hidden])';
const NOTE_ALERT = `${NOTES_PANEL} [role="alert"]`;
const NOTE_URL = (id) => `/analyze?l=45.1&r=40.1&note=${id}`;
const UNSAVED_TEXT = 'Typed here and not saved yet. ';
const TYPE_IN_NOTE = [
    { wait: `${NOTES_PANEL} .analyze-editor` },
    { tap: '.analyze-editor-toolbar .analyze-editor-button:nth-child(2)' },
    { type: ['#note-body', UNSAVED_TEXT] },
];
const EXPECT_NOTE_TEXT = [{ expectValue: ['#note-body', UNSAVED_TEXT] }, { hit: '#note-body' }];
const SAVE_NOTE = { tap: '.analyze-editor-actions .analyze-editor-button--primary' };
const PINNED_BODY = '#pinned-note-102-body';

const PHASES = {
    p2: [
        { name: 'settings-keys', url: '/settings', steps: [{ wait: '.settings-key' }] },
        {
            name: 'settings-new-key',
            url: '/settings',
            steps: [
                { wait: '.settings-key' },
                { type: ['#key-name', 'Reading group'] },
                { click: 'button[type="submit"]' },
                { wait: '.settings-secret' },
            ],
        },
        { name: 'scrolls-list', url: '/scrolls', steps: [{ wait: '.scrolls-row' }] },
        { name: 'scrolls-open', url: '/scrolls?scroll=1', steps: [{ wait: '.scrolls-block--question' }] },
        {
            name: 'scrolls-answered',
            url: '/scrolls?scroll=1',
            steps: [
                { wait: '.scrolls-block--question' },
                { type: ['.scrolls-answer-input', 'Because new life is given, not earned.'] },
                { click: '.scrolls-answer-actions button' },
                { wait: '.scrolls-status' },
                { waitText: ['.scrolls-row[aria-expanded="true"] .scrolls-row-meta', '2 of 2 answered'] },
            ],
        },
    ],
    'phone-page': [
        { name: 'passage-top', url: PHONE_PAGE_URL, steps: [...PHONE_PAGE_READY, PHONE_PAGE_AVATAR, { hit: VERSE_NUMBER(1) }] },
        {
            name: 'passage-scrolled',
            url: PHONE_PAGE_URL,
            steps: [...PHONE_PAGE_READY, { scrollTo: 600, ...PHONE }, PHONE_PAGE_AVATAR],
        },
        {
            name: 'selection',
            url: PHONE_PAGE_URL,
            steps: [
                ...PHONE_PAGE_READY,
                { tap: VERSE_NUMBER(1) },
                { tap: VERSE_NUMBER(2) },
                { hit: '.analyze-selection-button--primary' },
                { hit: '.analyze-selection-tray-actions .analyze-selection-button:last-child' },
                ...SWITCHER_BUTTONS.map((hit) => ({ hit, ...PHONE })),
            ],
        },
        {
            name: 'selection-cleared',
            url: PHONE_PAGE_URL,
            steps: [
                ...PHONE_PAGE_READY,
                { tap: VERSE_NUMBER(1) },
                { tap: VERSE_NUMBER(2) },
                { tap: '.analyze-selection-tray-actions .analyze-selection-button:last-child' },
                { gone: '.analyze-selection-tray' },
            ],
        },
        {
            name: 'menu-open',
            url: PHONE_PAGE_URL,
            steps: [...PHONE_PAGE_READY, { tap: '.profile-icon' }, { hit: '.profile-panel .industrial-button' }],
        },
        {
            name: 'passage-bottom',
            url: PHONE_PAGE_URL,
            steps: [
                ...PHONE_PAGE_READY,
                { scrollTo: 'bottom', ...PHONE },
                { hit: `${PRIMARY} .analyze-footer-button[aria-label="Previous chapter"]`, ...PHONE },
                { hit: `${PRIMARY} .analyze-footer-button[aria-label="Next chapter"]`, ...PHONE },
            ],
        },
        {
            name: 'notes',
            url: PHONE_PAGE_URL,
            steps: [...PHONE_PAGE_READY, { tap: SWITCHER_BUTTONS[2], ...PHONE }, { wait: '.analyze-panel--notes:not([hidden])', ...PHONE }],
        },
        {
            name: 'compare',
            url: PHONE_PAGE_URL,
            steps: [...PHONE_PAGE_READY, { tap: SWITCHER_BUTTONS[0], ...PHONE }],
        },
        {
            name: 'scroll-kept',
            url: PHONE_PAGE_URL,
            steps: [
                ...PHONE_PAGE_READY,
                { scrollTo: 900, ...PHONE },
                { tap: SWITCHER_BUTTONS[2], ...PHONE },
                { tap: SWITCHER_BUTTONS[1], ...PHONE },
                { expectScrollY: [880, 920], ...PHONE },
            ],
        },
    ].map((state) => ({ ...state, viewportOnly: true })),
    'phone-title': [
        { name: 'passage-top', url: TITLE_URL, steps: [
            ...TITLE_READY,
            { noneVisible: HEADER, ...PHONE },
            { someVisible: HEADER, ...DESKTOP },
            { someVisible: '.analyze-left-switch', ...DESKTOP },
            { below: [VERSE_NUMBER(1), STRIP], ...PHONE },
            TITLE_AVATAR,
        ] },
        { name: 'notes', url: TITLE_URL, steps: [
            ...TITLE_READY,
            { tap: SWITCHER_BUTTONS[2], ...PHONE },
            { waitText: [STRIP, 'John 13 notes'], ...PHONE },
            { wait: '.analyze-panel--notes:not([hidden])' },
            { noneVisible: HEADER, ...PHONE },
            { someVisible: HEADER, ...DESKTOP },
            { below: ['.analyze-panel--notes .analyze-panel-body', STRIP], ...PHONE },
            TITLE_AVATAR,
        ] },
        { name: 'compare', url: TITLE_URL, steps: [
            ...TITLE_READY,
            { tap: SWITCHER_BUTTONS[0], ...PHONE },
            { waitText: [STRIP, 'Matthew 1'], ...PHONE },
            { hit: TOGGLE_COMPARE },
            { hit: TOGGLE_SCROLLS },
            TITLE_AVATAR,
        ] },
        { name: 'scrolls', url: '/analyze?l=43.3&r=40.1', steps: [
            { wait: VERSE_NUMBER(1) },
            { tap: SWITCHER_BUTTONS[0], ...PHONE },
            { tap: TOGGLE_SCROLLS },
            { wait: '.analyze-scrolls-panel .scrolls-block' },
            { waitText: [STRIP, 'Born again'], ...PHONE },
            { noneVisible: HEADER, ...PHONE },
            { hit: TOGGLE_COMPARE },
            { hit: TOGGLE_SCROLLS },
            TITLE_AVATAR,
        ] },
        { name: 'scroll-kept-note', url: TITLE_URL, steps: [
            ...TITLE_READY,
            { scrollTo: 900, ...PHONE },
            { tapInView: `${PRIMARY} .analyze-verse-number`, ...PHONE },
            { tap: '.analyze-selection-button--primary', ...PHONE },
            { wait: '.analyze-panel--notes:not([hidden]) .analyze-editor', ...PHONE },
            { tap: '.analyze-editor-toolbar .analyze-editor-button:nth-child(2)', ...PHONE },
            { type: ['#note-title', 'The teacher washes feet'], ...PHONE },
            { type: ['#note-body', 'Service is the shape of his love.'], ...PHONE },
            { tap: '.analyze-editor-actions .analyze-editor-button--primary', ...PHONE },
            { waitText: ['.analyze-editor-title', 'The teacher washes feet'], ...PHONE },
            { tap: SWITCHER_BUTTONS[1], ...PHONE },
            { expectScrollY: [880, 920], ...PHONE },
        ] },
    ].map((state) => ({ ...state, viewportOnly: true })),
    'sticky-place': [
        { name: 'note-write', url: STICKY_URL, steps: [
            ...STICKY_READY, SCROLL_PASSAGE, EXPECT_PASSAGE_VERSE, ...WRITE_NOTE, SHOW_PASSAGE, EXPECT_PASSAGE_VERSE,
        ] },
        { name: 'tray', url: STICKY_URL, steps: [
            ...STICKY_READY, SCROLL_PASSAGE, EXPECT_PASSAGE_VERSE,
            { tapInView: `${PRIMARY} .analyze-verse-number` },
            { wait: '.analyze-selection-tray' },
            EXPECT_PASSAGE_VERSE,
        ] },
        { name: 'reload', url: STICKY_URL, steps: [
            ...STICKY_READY, SCROLL_PASSAGE, EXPECT_PASSAGE_VERSE, { reload: true }, EXPECT_PASSAGE_VERSE,
        ] },
        { name: 'fresh-chapter', url: STICKY_URL, steps: [
            ...STICKY_READY, SCROLL_PASSAGE, EXPECT_PASSAGE_VERSE,
            { click: `${PRIMARY} .analyze-footer-button[aria-label="Next chapter"]` },
            { waitText: [STRIP, 'John 14'], ...PHONE },
            { expectTopVerse: ['passage', 1] },
        ] },
        { name: 'compare-kept', url: STICKY_URL, steps: [
            ...STICKY_READY,
            { tap: SWITCHER_BUTTONS[0], ...PHONE },
            { scrollToVerse: ['compare', STICKY_VERSE] },
            { expectTopVerse: ['compare', STICKY_VERSE] },
            SHOW_PASSAGE,
            ...WRITE_NOTE,
            { tap: SWITCHER_BUTTONS[0], ...PHONE },
            { expectTopVerse: ['compare', STICKY_VERSE] },
        ] },
    ].map((state) => ({ ...state, viewportOnly: true })),
    'note-guard': [
        { name: 'delete-question', url: NOTE_URL(101), viewportOnly: true, steps: [
            { wait: `${NOTES_PANEL} .analyze-editor` },
            { tap: '.analyze-editor-toolbar .analyze-editor-button--danger' },
            { waitText: ['.thoughts-confirm-question', 'Delete this note?'] },
            { hit: '.thoughts-confirm button:nth-of-type(1)' },
            { hit: '.thoughts-confirm button:nth-of-type(2)' },
        ] },
        { name: 'chapter-change', url: NOTE_URL(101), viewportOnly: true, steps: [
            ...TYPE_IN_NOTE,
            { tap: SWITCHER_BUTTONS[1], ...PHONE },
            { click: `${PRIMARY} .analyze-footer-button[aria-label="Next chapter"]` },
            { waitText: [STRIP, 'Romans 2'], ...PHONE },
            { waitText: [`${PRIMARY} ${HEADER}`, 'Romans 2'], ...DESKTOP },
            { tap: SWITCHER_BUTTONS[2], ...PHONE },
            ...EXPECT_NOTE_TEXT,
        ] },
        { name: 'analyze-stale', url: NOTE_URL(102), viewportOnly: true, steps: [
            ...TYPE_IN_NOTE,
            SAVE_NOTE,
            { waitText: [NOTE_ALERT, 'This note changed on another device.'] },
            ...EXPECT_NOTE_TEXT,
            { hit: NOTE_ALERT },
        ] },
        { name: 'thoughts-stale', url: '/thoughts?book=45', steps: [
            { tap: '.thoughts-spine', ...PHONE },
            // Focusing the row mounts its pencil; the second press unselects it.
            { tap: '.thoughts-pin-check' },
            { tap: '.thoughts-pin-check' },
            { tap: '.thoughts-pin-edit' },
            { type: [PINNED_BODY, UNSAVED_TEXT] },
            { tap: '.thoughts-pin-form button[type="submit"]' },
            { waitText: ['.thoughts-message--error', 'This note changed on another device.'] },
            { expectValue: [PINNED_BODY, UNSAVED_TEXT] },
            { hit: PINNED_BODY },
            { hit: '.thoughts-message--error' },
        ] },
        { name: 'analyze-expired', url: NOTE_URL(103), viewportOnly: true, steps: [
            ...TYPE_IN_NOTE,
            SAVE_NOTE,
            { waitText: [NOTE_ALERT, 'Your text is kept in this tab.'] },
            ...EXPECT_NOTE_TEXT,
            { hit: `${NOTE_ALERT} a` },
        ] },
    ],
    p3: [
        {
            name: 'analyze-scrolls-covering',
            url: '/analyze?l=43.3&r=40.1&side=scrolls',
            steps: [OPEN_LEFT_SLOT_ON_PHONE, { wait: '.analyze-scrolls-panel .scrolls-block' }],
        },
        {
            name: 'analyze-scrolls-list',
            url: '/analyze?l=1.1&r=40.1&side=scrolls',
            steps: [OPEN_LEFT_SLOT_ON_PHONE, { wait: '.analyze-scrolls-panel .scrolls-row' }],
        },
        {
            name: 'analyze-compare',
            url: '/analyze?l=43.3&r=40.1',
            steps: [OPEN_LEFT_SLOT_ON_PHONE, { wait: '.analyze-left-switch' }],
        },
    ],
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const freePort = () => new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        server.close(() => resolve(port));
    });
});

const unsignedToken = () => {
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const exp = Math.floor(Date.now() / 1000) + SECONDS_PER_DAY;
    return `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ id: 1, access: 1, exp })}.`;
};

const CONTENT_TYPES = {
    '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
    '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.map': 'application/json',
};

// Resolves to { server, reset }. reset() restores the fixtures, so a write made
// in one shot (a saved answer) never leaks into the next viewport's shot.
const startServer = (buildDir, port) => {
    let api = createFixtureApi();
    const reset = () => { api = createFixtureApi(); };
    const server = http.createServer((req, res) => {
        const { pathname, search } = new URL(req.url, 'http://localhost');
        if (pathname.startsWith('/api/')) {
            const chunks = [];
            req.on('data', (chunk) => chunks.push(chunk));
            req.on('end', () => {
                const raw = Buffer.concat(chunks).toString();
                const { status, body } = api(req.method, pathname.slice('/api'.length) + search, raw ? JSON.parse(raw) : undefined);
                res.writeHead(status, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(body));
            });
            return;
        }
        const requested = path.join(buildDir, path.normalize(pathname));
        const isFile = requested.startsWith(buildDir) && fs.existsSync(requested) && fs.statSync(requested).isFile();
        const file = isFile ? requested : path.join(buildDir, 'index.html');
        res.writeHead(200, { 'Content-Type': CONTENT_TYPES[path.extname(file)] || 'application/octet-stream' });
        fs.createReadStream(file).pipe(res);
    });
    return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, reset })));
};

const buildClient = (buildDir, port) => {
    const result = spawnSync('npx', ['react-scripts', 'build'], {
        cwd: CLIENT_DIR,
        env: { ...process.env, REACT_APP_URL: `http://127.0.0.1:${port}/api`, BUILD_PATH: buildDir, CI: 'false' },
        stdio: ['ignore', 'ignore', 'inherit'],
    });
    if (result.status !== 0) throw new Error('client build failed');
};

// A minimal CDP client over the browser's websocket; commands carry a sessionId.
const connect = (url) => new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const pending = new Map();
    let nextId = 0;
    ws.onmessage = (event) => {
        const message = JSON.parse(event.data);
        const waiter = pending.get(message.id);
        if (!waiter) return;
        pending.delete(message.id);
        if (message.error) waiter.reject(new Error(`${waiter.method}: ${message.error.message}`));
        else waiter.resolve(message.result);
    };
    ws.onerror = () => reject(new Error('could not connect to Chrome'));
    ws.onopen = () => resolve({
        send: (method, params = {}, sessionId) => new Promise((res, rej) => {
            nextId += 1;
            pending.set(nextId, { resolve: res, reject: rej, method });
            ws.send(JSON.stringify({ id: nextId, method, params, sessionId }));
        }),
        close: () => ws.close(),
    });
});

const launchChrome = async (debugPort, profileDir) => {
    const chrome = spawn(process.env.CHROME || DEFAULT_CHROME, [
        '--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profileDir}`,
        '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', 'about:blank',
    ], { stdio: 'ignore' });
    for (let i = 0; i < WAIT_TIMEOUT_MS / 100; i += 1) {
        try {
            const response = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
            const { webSocketDebuggerUrl } = await response.json();
            return { chrome, cdp: await connect(webSocketDebuggerUrl) };
        } catch {
            await sleep(100);
        }
    }
    chrome.kill();
    throw new Error('Chrome did not start');
};

const evaluate = async (cdp, sessionId, expression) => {
    const { result, exceptionDetails } = await cdp.send(
        'Runtime.evaluate', { expression, returnByValue: true }, sessionId,
    );
    if (exceptionDetails) throw new Error(`evaluate failed: ${exceptionDetails.text}`);
    return result.value;
};

const waitFor = async (cdp, sessionId, selector) => {
    const deadline = Date.now() + WAIT_TIMEOUT_MS;
    while (Date.now() < deadline) {
        if (await evaluate(cdp, sessionId, `!!document.querySelector(${JSON.stringify(selector)})`)) return;
        await sleep(POLL_MS);
    }
    throw new Error(`timed out waiting for ${selector}`);
};

const waitForText = async (cdp, sessionId, selector, text) => {
    const deadline = Date.now() + WAIT_TIMEOUT_MS;
    const probe = `(document.querySelector(${JSON.stringify(selector)}) || {}).textContent || ''`;
    while (Date.now() < deadline) {
        if ((await evaluate(cdp, sessionId, probe)).includes(text)) return;
        await sleep(POLL_MS);
    }
    throw new Error(`timed out waiting for "${text}" in ${selector}`);
};

const centreOf = (selector) => `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const top = document.elementFromPoint(x, y);
    return { x, y, isHit: !!top && (top === el || el.contains(top)), covered: top ? top.className || top.tagName : 'nothing' };
})()`;

const hitTest = async (cdp, sessionId, selector) => {
    await waitFor(cdp, sessionId, selector);
    // A rising tray is briefly offset; a control that is truly covered stays covered.
    let centre = await evaluate(cdp, sessionId, centreOf(selector));
    for (let i = 0; i < HIT_SETTLE_POLLS && !centre.isHit; i += 1) {
        await sleep(POLL_MS);
        centre = await evaluate(cdp, sessionId, centreOf(selector));
    }
    if (!centre.isHit) throw new Error(`${selector} is covered at its centre by ${centre.covered}`);
    return centre;
};

const pressAt = async (cdp, sessionId, { x, y }) => {
    const press = { x, y, button: 'left', clickCount: 1 };
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }, sessionId);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...press }, sessionId);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...press }, sessionId);
};

const tap = async (cdp, sessionId, selector) => pressAt(cdp, sessionId, await hitTest(cdp, sessionId, selector));

// Clear of the fixed strip above and the switcher below.
const CHROME_CLEARANCE_PX = 120;
const tapInView = async (cdp, sessionId, selector) => {
    await waitFor(cdp, sessionId, selector);
    const point = await evaluate(cdp, sessionId, `(() => {
        const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => {
            const r = e.getBoundingClientRect();
            return r.top >= ${CHROME_CLEARANCE_PX} && r.bottom <= window.innerHeight - ${CHROME_CLEARANCE_PX};
        });
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (!point) throw new Error(`no ${selector} is in view`);
    return pressAt(cdp, sessionId, point);
};

const VISIBLE_COUNT = (selector) => `[...document.querySelectorAll(${JSON.stringify(selector)})].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
}).length`;

const waitUntil = async (cdp, sessionId, expression, failure) => {
    const deadline = Date.now() + WAIT_TIMEOUT_MS;
    while (Date.now() < deadline) {
        if (await evaluate(cdp, sessionId, expression)) return;
        await sleep(POLL_MS);
    }
    throw new Error(failure);
};

// The edge verses scroll under: the strip's bottom on a phone, else the panel body's top.
const edgeOf = (panel) => `(() => {
    const strip = document.querySelector('.analyze-phone-strip');
    if (strip) return strip.getBoundingClientRect().bottom;
    return document.querySelector(${JSON.stringify(`${PANEL_SELECTORS[panel]} .analyze-panel-body`)}).getBoundingClientRect().top;
})()`;
const TOP_VERSE_TOLERANCE_PX = 2;
const topVerseOf = (panel) => `(() => {
    const edge = ${edgeOf(panel)};
    const row = [...document.querySelectorAll(${JSON.stringify(`${PANEL_SELECTORS[panel]} .analyze-verse`)})]
        .find((e) => e.getBoundingClientRect().bottom > edge + ${TOP_VERSE_TOLERANCE_PX});
    const label = row && row.querySelector('.analyze-verse-number').getAttribute('aria-label');
    return label ? Number(label.replace('Verse ', '')) : null;
})()`;

const scrollToVerse = async (cdp, sessionId, [panel, n]) => {
    const selector = `${PANEL_SELECTORS[panel]} .analyze-verse-number[aria-label="Verse ${n}"]`;
    await waitFor(cdp, sessionId, selector);
    await evaluate(cdp, sessionId, `(() => {
        const delta = document.querySelector(${JSON.stringify(selector)}).closest('.analyze-verse').getBoundingClientRect().top - ${edgeOf(panel)};
        const body = document.querySelector(${JSON.stringify(`${PANEL_SELECTORS[panel]} .analyze-panel-body`)});
        if (document.querySelector('.analyze-phone-strip')) window.scrollBy(0, delta);
        else body.scrollTop += delta;
    })()`);
    return sleep(300);
};

const expectTopVerse = (cdp, sessionId, [panel, n]) => waitUntil(
    cdp, sessionId, `${topVerseOf(panel)} === ${n}`, `the top verse of ${panel} is not ${n}`,
);

const reload = async (cdp, sessionId) => {
    await cdp.send('Page.reload', {}, sessionId);
    await sleep(300);
    await waitFor(cdp, sessionId, VERSE_NUMBER(1));
};

const runStep = async (cdp, sessionId, step) => {
    if (step.reload) return reload(cdp, sessionId);
    if (step.scrollToVerse) return scrollToVerse(cdp, sessionId, step.scrollToVerse);
    if (step.expectTopVerse) return expectTopVerse(cdp, sessionId, step.expectTopVerse);
    if (step.tap) return tap(cdp, sessionId, step.tap);
    if (step.hit) return hitTest(cdp, sessionId, step.hit);
    if (step.tapInView) return tapInView(cdp, sessionId, step.tapInView);
    if (step.noneVisible) {
        const count = await evaluate(cdp, sessionId, VISIBLE_COUNT(step.noneVisible));
        if (count > 0) throw new Error(`${count} ${step.noneVisible} should not be visible`);
        return undefined;
    }
    if (step.someVisible) {
        await waitFor(cdp, sessionId, step.someVisible);
        if (!(await evaluate(cdp, sessionId, VISIBLE_COUNT(step.someVisible)))) {
            throw new Error(`${step.someVisible} is not visible`);
        }
        return undefined;
    }
    if (step.below) {
        const [selector, ref] = step.below;
        await waitFor(cdp, sessionId, selector);
        await waitFor(cdp, sessionId, ref);
        const probe = `document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().top >= document.querySelector(${JSON.stringify(ref)}).getBoundingClientRect().bottom - 0.5`;
        return waitUntil(cdp, sessionId, probe, `${selector} starts above the bottom of ${ref}`);
    }
    if (step.scrollTo !== undefined) {
        const y = step.scrollTo === 'bottom' ? 'document.documentElement.scrollHeight' : step.scrollTo;
        await evaluate(cdp, sessionId, `window.scrollTo(0, ${y})`);
        return sleep(200);
    }
    if (step.gone) {
        return waitUntil(cdp, sessionId, `!document.querySelector(${JSON.stringify(step.gone)})`, `${step.gone} is still there`);
    }
    if (step.expectScrollY) {
        const [min, max] = step.expectScrollY;
        return waitUntil(
            cdp, sessionId, `window.scrollY >= ${min} && window.scrollY <= ${max}`,
            `scrollY is not within ${min}-${max}`,
        );
    }
    if (step.expectValue) {
        const [selector, text] = step.expectValue;
        const probe = `((document.querySelector(${JSON.stringify(selector)}) || {}).value || '').includes(${JSON.stringify(text)})`;
        return waitUntil(cdp, sessionId, probe, `${selector} does not hold "${text}"`);
    }
    if (step.wait) return waitFor(cdp, sessionId, step.wait);
    if (step.waitText) return waitForText(cdp, sessionId, ...step.waitText);
    if (step.click) {
        await waitFor(cdp, sessionId, step.click);
        return evaluate(cdp, sessionId, `document.querySelector(${JSON.stringify(step.click)}).click()`);
    }
    const [selector, text] = step.type;
    await waitFor(cdp, sessionId, selector);
    await evaluate(cdp, sessionId, `document.querySelector(${JSON.stringify(selector)}).focus()`);
    return cdp.send('Input.insertText', { text }, sessionId);
};

// Full page from the top, or (viewportOnly) exactly what the viewport shows now.
const captureOptions = async (cdp, sessionId, state, viewport) => {
    if (state.viewportOnly) return { format: 'png' };
    const height = await evaluate(cdp, sessionId, 'Math.ceil(document.documentElement.scrollHeight)');
    return {
        format: 'png',
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: viewport.width, height: Math.max(height, viewport.height), scale: 1 },
    };
};

const shoot = async (cdp, origin, state, viewportName, outDir) => {
    const viewport = VIEWPORTS[viewportName];
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    try {
        await cdp.send('Page.enable', {}, sessionId);
        await cdp.send('Emulation.setDeviceMetricsOverride', {
            width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: viewport.mobile,
        }, sessionId);
        await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
            // sessionStorage lives as long as this tab, so a reload keeps the rest of localStorage.
            source: `if (!sessionStorage.getItem('shots-started')) { localStorage.clear(); sessionStorage.setItem('shots-started', '1'); }
                localStorage.setItem('token', ${JSON.stringify(unsignedToken())});`,
        }, sessionId);
        await cdp.send('Page.navigate', { url: `${origin}${state.url}` }, sessionId);
        const applies = (s) => (!s.phoneOnly || viewportName === 'phone') && (!s.desktopOnly || viewportName === 'desktop');
        for (const step of state.steps.filter(applies)) await runStep(cdp, sessionId, step);
        await sleep(300);

        const { data } = await cdp.send('Page.captureScreenshot', await captureOptions(cdp, sessionId, state, viewport), sessionId);
        fs.writeFileSync(path.join(outDir, `${state.name}-${viewportName}.png`), Buffer.from(data, 'base64'));
    } finally {
        await cdp.send('Target.closeTarget', { targetId });
    }
};

// Returns 1 when two phone shots in outDir are the same bytes.
const reportIdenticalPhoneShots = (outDir) => {
    const seen = new Map();
    let clashes = 0;
    for (const file of fs.readdirSync(outDir).filter((f) => f.endsWith('-phone.png'))) {
        const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(outDir, file))).digest('hex');
        if (seen.has(hash)) {
            console.error(`FAIL ${file} is byte-identical to ${seen.get(hash)}`);
            clashes = 1;
        }
        seen.set(hash, file);
    }
    return clashes;
};

const main = async () => {
    const phase = process.argv[2];
    const states = PHASES[phase];
    if (!states) {
        console.error(`Unknown phase "${phase}". Known: ${Object.keys(PHASES).join(', ')}`);
        return 1;
    }

    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-shots-'));
    const outDir = path.join(REPO_ROOT, 'render-shots', phase);
    // Empty first so every file left in the folder comes from this run.
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.mkdirSync(outDir, { recursive: true });
    const port = await freePort();
    let server;
    let browser;
    let failures = 0;
    try {
        buildClient(path.join(workDir, 'build'), port);
        const started = await startServer(path.join(workDir, 'build'), port);
        server = started.server;
        browser = await launchChrome(await freePort(), path.join(workDir, 'profile'));
        for (const state of states) {
            for (const viewportName of Object.keys(VIEWPORTS)) {
                try {
                    started.reset();
                    await shoot(browser.cdp, `http://127.0.0.1:${port}`, state, viewportName, outDir);
                    console.log(`ok   ${state.name}-${viewportName}`);
                } catch (err) {
                    failures += 1;
                    console.error(`FAIL ${state.name}-${viewportName}: ${err.message}`);
                }
            }
        }
    } catch (err) {
        console.error(err.message);
        failures += 1;
    } finally {
        if (browser) {
            browser.cdp.close();
            const hasExited = new Promise((resolve) => browser.chrome.once('exit', resolve));
            browser.chrome.kill();
            await hasExited;
        }
        if (server) server.close();
        fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
    if (failures === 0 && DISTINCT_PHONE_SHOTS.has(phase)) failures += reportIdenticalPhoneShots(outDir);
    return failures === 0 ? 0 : 1;
};

main().then((code) => process.exit(code));
