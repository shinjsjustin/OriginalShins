// Canned API answers for the headless render script. Stateful only where a
// state needs it: saving an answer is echoed back and kept for the next read,
// and notes are created, anchored, edited and listed back.

const FIXTURE_BOOKS = { GENESIS: 1, MATTHEW: 40, JOHN: 43, PSALMS: 19, ROMANS: 45 };

// Analyze reads the canon for its pickers and panel titles; a few books do.
const chaptersOf = (counts) => counts.map((verseCount, i) => ({ number: i + 1, verseCount }));
const BOOKS = [
    { id: 1, name: 'Genesis', abbrev: 'Gen', testament: 'OT', canonicalOrder: 1, chapters: chaptersOf([5, 5, 5]) },
    { id: 19, name: 'Psalms', abbrev: 'Ps', testament: 'OT', canonicalOrder: 19, chapters: chaptersOf(Array(23).fill(6)) },
    { id: 40, name: 'Matthew', abbrev: 'Matt', testament: 'NT', canonicalOrder: 40, chapters: chaptersOf([38, 6, 6]) },
    { id: 43, name: 'John', abbrev: 'John', testament: 'NT', canonicalOrder: 43, chapters: chaptersOf([6, 6, 8, 6, 6, 6, 6, 6, 6, 6, 6, 6, 38, 6]) },
    { id: 45, name: 'Romans', abbrev: 'Rom', testament: 'NT', canonicalOrder: 45, chapters: chaptersOf([5, 5, 5, 5, 5]) },
].map((book) => ({ ...book, chapterCount: book.chapters.length }));

const VERSE_TEXTS = [
    'In the beginning was the Word, and the Word was with God.',
    'He came to Jesus by night and said to him, Rabbi, we know that you are a teacher come from God.',
    'The wind blows where it wishes, and you hear its sound.',
    'For God so loved the world, that he gave his only Son.',
    'Whoever believes in him is not condemned.',
];

const chapterPayload = (book, number) => {
    const chapter = book.chapters[number - 1];
    const before = BOOKS.slice(0, BOOKS.indexOf(book)).reduce((n, b) => n + b.chapters.reduce((m, c) => m + c.verseCount, 0), 0)
        + book.chapters.slice(0, number - 1).reduce((n, c) => n + c.verseCount, 0);
    const verses = Array.from({ length: chapter.verseCount }, (_, i) => ({
        id: before + i + 1,
        verseIndex: before + i + 1,
        verse: i + 1,
        text: VERSE_TEXTS[i % VERSE_TEXTS.length],
    }));
    return {
        book: { id: book.id, name: book.name },
        chapter: { number, verseCount: chapter.verseCount, startIndex: before + 1, endIndex: before + verses.length },
        verses,
        references: [],
    };
};

const keys = [
    { id: 1, name: 'My GPT', hint: 'a1b2', createdAt: '2026-10-02T15:04:00.000Z', lastUsedAt: '2026-11-17T09:30:00.000Z' },
    { id: 2, name: 'Study notebook', hint: 'c3d4', createdAt: '2026-11-05T18:20:00.000Z', lastUsedAt: null },
];

const NEW_KEY_SECRET = 'scr_9f8e7d6c5b4a39281706f5e4d3c2b1a0';

const noAnswer = null;
const block = (id, position, kind, body, extra = {}) => ({
    id, position, kind, body, reference: null, answer: noAnswer, ...extra,
});

const buildScrolls = () => [
    {
        id: 1,
        title: 'Born again',
        passage: { bookId: FIXTURE_BOOKS.JOHN, bookName: 'John', startChapter: 3, startVerse: 1, endChapter: 3, endVerse: 21 },
        createdAt: '2026-11-15T12:00:00.000Z',
        updatedAt: '2026-11-15T12:00:00.000Z',
        blocks: [
            block(11, 0, 'note', 'Nicodemus comes **by night**, a teacher of Israel who still has questions.'),
            block(12, 1, 'question', 'Why does Jesus answer a question about signs with talk of birth?'),
            block(13, 2, 'reference', 'The same word for wind and spirit appears here.', {
                reference: { bookId: FIXTURE_BOOKS.JOHN, chapter: 3, startVerse: 8, endVerse: 8 },
            }),
            block(14, 3, 'idea', 'Belief in this chapter is something received before it is something done.'),
            block(15, 4, 'question', 'What does it mean to you that God loved the world?', {
                answer: {
                    text: 'It means the invitation is wider than I tend to assume.',
                    answeredAt: '2026-11-16T08:00:00.000Z',
                    updatedAt: '2026-11-16T08:00:00.000Z',
                },
            }),
        ],
    },
    {
        id: 2,
        title: 'The shepherd psalm',
        passage: { bookId: FIXTURE_BOOKS.PSALMS, bookName: 'Psalms', startChapter: 23, startVerse: 1, endChapter: 23, endVerse: null },
        createdAt: '2026-11-10T12:00:00.000Z',
        updatedAt: '2026-11-10T12:00:00.000Z',
        blocks: [
            block(21, 0, 'note', 'A psalm of David, spoken in the first person.'),
            block(22, 1, 'question', 'Where in your week is the valley of the shadow?'),
        ],
    },
    {
        id: 3,
        title: 'Justified by faith',
        passage: { bookId: FIXTURE_BOOKS.ROMANS, bookName: 'Romans', startChapter: 4, startVerse: 1, endChapter: 5, endVerse: 11 },
        createdAt: '2026-10-28T12:00:00.000Z',
        updatedAt: '2026-10-28T12:00:00.000Z',
        blocks: [block(31, 0, 'note', 'Abraham is the test case Paul chooses.')],
    },
];

const toSummary = ({ blocks, ...scroll }) => {
    const questions = blocks.filter((b) => b.kind === 'question');
    return {
        ...scroll,
        blockCount: blocks.length,
        questionCount: questions.length,
        answeredCount: questions.filter((b) => b.answer).length,
    };
};

const NOTE_TIME = '2026-11-19T10:00:00.000Z';
const NOTE_WRITE_STEP_MS = 1000;

// Notes already written, for the note-guard states. They sit in Romans 1, which
// no other phase opens, with ids clear of the ones POST hands out.
const SEEDED_NOTES = [
    { id: 101, title: 'No condemnation', body: 'Paul starts from what God has already done.' },
    { id: 102, title: 'Changed elsewhere', body: 'This one was also edited on the laptop.' },
    { id: 103, title: 'Left open overnight', body: 'The login ran out while this was open.' },
];
// The notes whose every PATCH is refused, and with what.
const REFUSED_PATCHES = {
    102: { status: 409, body: { error: 'Note was changed elsewhere' } },
    103: { status: 401, body: { error: 'Token expired' } },
};
const PINNED_NOTE = SEEDED_NOTES[1];

const createFixtureApi = () => {
    const scrolls = buildScrolls();
    const notes = [];
    let nextNoteId = 1;
    let nextReferenceId = 1;
    let noteWrites = 0;

    const addReference = (note, reference) => {
        const book = BOOKS.find((b) => b.id === reference.bookId);
        const { verses } = chapterPayload(book, reference.chapter);
        const verseIndexOf = (n) => verses.find((v) => v.verse === n).verseIndex;
        note.references.push({
            id: nextReferenceId++,
            ...reference,
            startIndex: verseIndexOf(reference.startVerse),
            endIndex: verseIndexOf(reference.endVerse),
        });
    };
    SEEDED_NOTES.forEach((seed) => {
        const note = { ...seed, createdAt: NOTE_TIME, updatedAt: NOTE_TIME, references: [], ideas: [], topics: [] };
        addReference(note, { bookId: FIXTURE_BOOKS.ROMANS, chapter: 1, startVerse: 1, endVerse: 1 });
        notes.push(note);
    });
    const notesFor = (bookId, chapter) => {
        const touches = (note) => note.references.some((r) => r.bookId === bookId && r.chapter === chapter);
        return {
            notes: notes.filter(touches),
            unreferenced: notes.filter((n) => n.references.length === 0),
        };
    };

    // Resolves to { status, body } for an /api path (the prefix already stripped).
    return (method, path, body) => {
        if (method === 'GET' && path === '/keys') return { status: 200, body: { keys } };
        if (method === 'POST' && path === '/keys') {
            return { status: 201, body: { key: { ...keys[0], id: 3, name: body.name }, secret: NEW_KEY_SECRET } };
        }
        if (method === 'GET' && path === '/books') return { status: 200, body: { books: BOOKS } };

        const chapterMatch = path.match(/^\/chapter\/(\d+)\/(\d+)$/);
        if (method === 'GET' && chapterMatch) {
            const book = BOOKS.find((b) => b.id === Number(chapterMatch[1]));
            const number = Number(chapterMatch[2]);
            return book && number >= 1 && number <= book.chapterCount
                ? { status: 200, body: chapterPayload(book, number) }
                : { status: 404, body: { error: 'Chapter not found' } };
        }
        const notesQuery = path.match(/^\/notes\?bookId=(\d+)&chapter=(\d+)$/);
        if (method === 'GET' && notesQuery) {
            return { status: 200, body: notesFor(Number(notesQuery[1]), Number(notesQuery[2])) };
        }
        if (method === 'POST' && path === '/notes') {
            const note = {
                id: nextNoteId++, title: body.title || '', body: body.body || '',
                createdAt: NOTE_TIME, updatedAt: NOTE_TIME, references: [], ideas: [], topics: [],
            };
            if (body.reference) addReference(note, body.reference);
            notes.push(note);
            return { status: 201, body: { note } };
        }
        const noteMatch = path.match(/^\/notes\/(\d+)(\/references)?$/);
        const note = noteMatch && notes.find((n) => n.id === Number(noteMatch[1]));
        if (noteMatch && !note) return { status: 404, body: { error: 'Not found' } };
        if (note && method === 'POST' && noteMatch[2]) {
            addReference(note, body);
            return { status: 201, body: { note } };
        }
        if (note && method === 'PATCH' && !noteMatch[2]) {
            if (REFUSED_PATCHES[note.id]) return REFUSED_PATCHES[note.id];
            noteWrites += 1;
            const updatedAt = new Date(Date.parse(NOTE_TIME) + noteWrites * NOTE_WRITE_STEP_MS).toISOString();
            Object.assign(note, { ...(body.title !== undefined && { title: body.title }), ...(body.body !== undefined && { body: body.body }), updatedAt });
            return { status: 200, body: { note } };
        }
        if (note && method === 'GET' && !noteMatch[2]) return { status: 200, body: { note } };
        if (method === 'GET' && path === '/pins') {
            const { id: itemId, title } = PINNED_NOTE;
            return { status: 200, body: { pins: [{ itemType: 'note', itemId, title, createdAt: NOTE_TIME }] } };
        }
        if (method === 'GET' && path.startsWith('/topics?')) return { status: 200, body: { topics: [] } };
        if (method === 'GET' && path.startsWith('/ideas?')) return { status: 200, body: { ideas: [] } };
        if (method === 'GET' && path === '/ideas') return { status: 200, body: { ideas: [] } };
        if (method === 'GET' && path.startsWith('/chapter-ideas?')) return { status: 200, body: { ideas: [] } };
        if (path === '/user/location') return { status: 200, body: { location: null } };

        const coveringMatch = path.match(/^\/scrolls\/covering\?book=(\d+)&chapter=(\d+)$/);
        if (method === 'GET' && coveringMatch) {
            const [bookId, chapter] = [Number(coveringMatch[1]), Number(coveringMatch[2])];
            const covering = scrolls.find(({ passage }) => passage.bookId === bookId
                && passage.startChapter <= chapter && chapter <= passage.endChapter);
            return { status: 200, body: { scroll: covering ? toSummary(covering) : null } };
        }

        if (method === 'GET' && path === '/scrolls') return { status: 200, body: { scrolls: scrolls.map(toSummary) } };

        const scrollMatch = path.match(/^\/scrolls\/(\d+)$/);
        if (method === 'GET' && scrollMatch) {
            const scroll = scrolls.find((s) => s.id === Number(scrollMatch[1]));
            return scroll
                ? { status: 200, body: { scroll: { ...toSummary(scroll), blocks: scroll.blocks } } }
                : { status: 404, body: { error: 'Not found' } };
        }

        const answerMatch = path.match(/^\/scrolls\/(\d+)\/blocks\/(\d+)\/answer$/);
        if (method === 'PUT' && answerMatch) {
            const scroll = scrolls.find((s) => s.id === Number(answerMatch[1]));
            const found = scroll && scroll.blocks.find((b) => b.id === Number(answerMatch[2]));
            if (!found) return { status: 404, body: { error: 'Not found' } };
            const now = '2026-11-19T10:00:00.000Z';
            found.answer = { text: body.answer, answeredAt: now, updatedAt: now };
            return { status: 200, body: { block: found } };
        }

        return { status: 404, body: { error: 'Not found' } };
    };
};

module.exports = { createFixtureApi };
