import { resetPageScroll } from './pageScroll';
import { resetPlaces } from './readingPlace';
import React from 'react';
import { act, render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import { MemoryRouter, useNavigate, useLocation } from 'react-router-dom';
import Analyze from './Analyze';

const books = [
    { id: 1, name: 'Genesis', abbrev: 'Gen', testament: 'OT', chapterCount: 50, canonicalOrder: 1,
      chapters: [{ number: 1, verseCount: 31 }] },
    { id: 40, name: 'Matthew', abbrev: 'Matt', testament: 'NT', chapterCount: 28, canonicalOrder: 40,
      chapters: [{ number: 1, verseCount: 25 }] },
];

const findBook = id => books.find(book => book.id === id);
const chapterStart = (bookId, chapter) => bookId * 1000 + chapter * 10;

let notes;
let references;

const referencesFor = (bookId, chapter) => references
    .filter(r => r.startIndex <= chapterStart(bookId, chapter) + 1
        && r.endIndex >= chapterStart(bookId, chapter))
    .map(r => ({ ...r, noteTitle: notes.find(n => n.id === r.noteId).title }));

const hydrate = note => ({
    ...note,
    references: references.filter(r => r.noteId === note.id),
    ideas: [],
    topics: [],
});

const respond = (body, status = 200) => Promise.resolve({
    ok: true, status, json: () => Promise.resolve(body),
});

const addStoredReference = (noteId, ref) => {
    const stored = {
        id: references.length + 1,
        noteId,
        ...ref,
        startIndex: chapterStart(ref.bookId, ref.chapter) + ref.startVerse - 1,
        endIndex: chapterStart(ref.bookId, ref.chapter) + ref.endVerse - 1,
    };
    references = [...references, stored];
};

const addNote = (title, reference) => {
    const note = { id: notes.length + 1, title, body: '', sortOrder: notes.length,
        createdAt: '2026-08-18T20:16:00.000Z', updatedAt: '2026-08-18T20:16:00.000Z' };
    notes = [...notes, note];
    if (reference) addStoredReference(note.id, reference);
    return note;
};

const handleRequest = (url, options = {}) => {
    const method = options.method || 'GET';
    const body = options.body ? JSON.parse(options.body) : undefined;

    if (url.endsWith('/books')) return respond({ books });
    if (url.endsWith('/user/location')) {
        return respond({ location: { primary: null, compare: null, noteId: null } });
    }

    if (url.endsWith('/user/reading-days')) return respond(null, 204);

    const chapter = /\/chapter\/(\d+)\/(\d+)$/.exec(url);
    if (chapter) {
        const bookId = Number(chapter[1]);
        const number = Number(chapter[2]);
        const book = findBook(bookId);
        const start = chapterStart(bookId, number);
        return respond({
            book: { id: book.id, name: book.name, abbrev: book.abbrev,
                    testament: book.testament, chapterCount: book.chapterCount },
            chapter: { number, verseCount: 2, startIndex: start, endIndex: start + 1 },
            verses: [1, 2].map(verse => ({
                id: start + verse - 1, verse, verseIndex: start + verse - 1,
                text: `${book.name} ${number}:${verse} text`,
            })),
            references: referencesFor(bookId, number),
        });
    }

    const notesQuery = /\/notes\?bookId=(\d+)&chapter=(\d+)$/.exec(url);
    if (notesQuery && method === 'GET') {
        const anchored = referencesFor(Number(notesQuery[1]), Number(notesQuery[2]));
        const ids = [...new Set(anchored.map(r => r.noteId))];
        return respond({
            notes: ids.map(id => hydrate(notes.find(n => n.id === id))),
            unreferenced: notes.filter(n => !references.some(r => r.noteId === n.id)).map(hydrate),
        });
    }

    if (url.endsWith('/notes') && method === 'POST') {
        return respond({ note: hydrate(addNote(body.title || 'Untitled note', body.reference)) }, 201);
    }

    const patch = /\/notes\/(\d+)$/.exec(url);
    if (patch && method === 'PATCH') {
        const id = Number(patch[1]);
        notes = notes.map(n => (n.id === id ? { ...n, ...body } : n));
        return respond({ note: hydrate(notes.find(n => n.id === id)) });
    }

    if (/\/scrolls\/covering\?/.test(url)) return respond({ scroll: null });
    if (url.endsWith('/scrolls')) return respond({ scrolls: [] });

    if (/\/ideas(\?book=\d+)?$/.test(url)) return respond({ ideas: [] });
    if (/\/chapter-ideas\?/.test(url)) return respond({ ideas: [] });

    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) });
};

const mockPhone = () => {
    window.matchMedia = jest.fn(query => ({
        matches: true,
        media: query,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
    }));
};

const BackButton = () => {
    const navigate = useNavigate();
    return <button onClick={() => navigate(-1)}>History back</button>;
};

const LocationProbe = () => <output data-testid="search">{useLocation().search}</output>;

const renderPhone = async (entry = '/analyze') => {
    await act(async () => {
        render(
            <MemoryRouter initialEntries={[entry]}>
                <Analyze />
                <BackButton />
                <LocationProbe />
            </MemoryRouter>
        );
    });
    await waitFor(() => {
        expect(document.querySelectorAll('.analyze-verse').length).toBeGreaterThan(0);
    });
};

const click = async element => {
    await act(async () => {
        fireEvent.click(element);
    });
};

const visible = name => screen.queryByRole('region', { name });

beforeEach(() => {
    resetPageScroll();
    resetPlaces();
    localStorage.clear();
    localStorage.setItem('token', 'test-token');
    notes = [];
    references = [];
    mockPhone();
    global.fetch = jest.fn(handleRequest);
});

afterEach(async () => {
    await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 0));
    });
    delete window.matchMedia;
    localStorage.clear();
});

describe('Analyze on a phone', () => {
    test('shows only the Passage panel first, with the switcher offering the others', async () => {
        await renderPhone();

        expect(visible('Passage')).toBeInTheDocument();
        expect(visible('Compare')).toBeNull();
        expect(visible('Notes')).toBeNull();

        const switcher = screen.getByRole('navigation', { name: 'Panels' });
        expect(within(switcher).getByRole('button', { name: 'Passage' })).toHaveAttribute('aria-pressed', 'true');
        expect(within(switcher).getByRole('button', { name: 'Compare' })).toBeInTheDocument();
        expect(within(switcher).getByRole('button', { name: 'Notes' })).toBeInTheDocument();
    });

    test('switching panels swaps which one is visible', async () => {
        await renderPhone();
        const switcher = screen.getByRole('navigation', { name: 'Panels' });

        await click(within(switcher).getByRole('button', { name: 'Compare' }));

        expect(visible('Compare')).toBeInTheDocument();
        expect(visible('Passage')).toBeNull();
    });

    test('renders no collapse tabs and no spines', async () => {
        await renderPhone();

        expect(screen.queryByRole('button', { name: /^Hide / })).toBeNull();
        expect(document.querySelector('.analyze-spine')).toBeNull();
    });

    test('tapping a rail marker shows Notes with that note open', async () => {
        addNote('Light and dark', { bookId: 1, chapter: 1, startVerse: 1, endVerse: 1 });
        await renderPhone('/analyze?l=1.1&r=40.1');

        await click(await screen.findByRole('button', { name: 'Go to note: Light and dark' }));

        expect(visible('Passage')).toBeNull();
        const notesPanel = await screen.findByRole('region', { name: 'Notes' });
        expect(within(notesPanel).getByRole('button', { name: '← All notes' })).toBeInTheDocument();
        expect(notesPanel).toHaveTextContent('Light and dark');
    });

    test('creating a note from tapped verses lands on Notes with the editor open', async () => {
        await renderPhone('/analyze?l=1.1&r=40.1');

        await click(document.querySelector('.analyze-panel--primary [data-verse-index="1010"]'));
        await click(screen.getByRole('button', { name: 'Add note' }));

        const notesPanel = await screen.findByRole('region', { name: 'Notes' });
        expect(visible('Passage')).toBeNull();
        expect(await within(notesPanel).findByRole('button', { name: '← All notes' })).toBeInTheDocument();
        expect(notes).toHaveLength(1);

        await click(within(notesPanel).getByRole('button', { name: 'Edit' }));
        fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Phone note' } });
        await click(within(notesPanel).getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(notes[0].title).toBe('Phone note'));
        expect(visible('Notes')).toBeInTheDocument();
    });

    test('Back after creating a note from tapped verses shows Passage again', async () => {
        await renderPhone('/analyze?l=1.1&r=40.1');

        await click(document.querySelector('.analyze-panel--primary [data-verse-index="1010"]'));
        await click(screen.getByRole('button', { name: 'Add note' }));
        await screen.findByRole('region', { name: 'Notes' });

        await click(screen.getByRole('button', { name: 'History back' }));

        expect(await screen.findByRole('region', { name: 'Passage' })).toBeInTheDocument();
        expect(visible('Notes')).toBeNull();
    });

    test('arriving with ?note= opens Notes without adding a history entry', async () => {
        addNote('Light and dark', { bookId: 1, chapter: 1, startVerse: 1, endVerse: 1 });
        await renderPhone('/analyze?l=1.1&note=1');
        await screen.findByRole('region', { name: 'Notes' });

        await click(screen.getByRole('button', { name: 'History back' }));

        expect(visible('Notes')).toBeInTheDocument();
    });

    test('a ?note= still in the URL does not pull the reader back to Notes', async () => {
        addNote('Light and dark', { bookId: 1, chapter: 1, startVerse: 1, endVerse: 1 });
        await renderPhone('/analyze?l=1.1&note=1');
        await screen.findByRole('region', { name: 'Notes' });
        const switcher = screen.getByRole('navigation', { name: 'Panels' });

        await click(within(switcher).getByRole('button', { name: 'Passage' }));

        expect(visible('Passage')).toBeInTheDocument();
        expect(visible('Notes')).toBeNull();
    });

    test('keeps the loaded verses on screen while the same chapter refetches', async () => {
        await renderPhone('/analyze?l=1.1&r=40.1');
        const before = document.querySelectorAll('.analyze-panel--primary .analyze-verse').length;

        // Every chapter request from here on never answers, as a slow refetch.
        const answer = global.fetch.getMockImplementation();
        global.fetch.mockImplementation((url, options) => (
            /\/chapter\//.test(url) ? new Promise(() => {}) : answer(url, options)
        ));

        await click(document.querySelector('.analyze-panel--primary [data-verse-index="1010"]'));
        await click(screen.getByRole('button', { name: 'Add note' }));
        await screen.findByRole('region', { name: 'Notes' });

        const primary = document.querySelector('.analyze-panel--primary');
        expect(primary.querySelectorAll('.analyze-verse')).toHaveLength(before);
        expect(primary).not.toHaveTextContent('Loading');
    });

    test('returns to the scroll position a panel was left at', async () => {
        window.scrollTo = jest.fn();
        await renderPhone('/analyze?l=1.1&r=40.1');
        const switcher = screen.getByRole('navigation', { name: 'Panels' });

        window.scrollY = 420;
        fireEvent.scroll(window);
        await click(within(switcher).getByRole('button', { name: 'Notes' }));
        expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);

        await click(within(switcher).getByRole('button', { name: 'Passage' }));
        expect(window.scrollTo).toHaveBeenLastCalledWith(0, 420);
    });

    test('the Scrolls toggle shows the Scrolls region and writes side=scrolls', async () => {
        await renderPhone('/analyze?l=1.1&r=40.1');
        const switcher = screen.getByRole('navigation', { name: 'Panels' });
        await click(within(switcher).getByRole('button', { name: 'Compare' }));

        await click(screen.getByRole('button', { name: 'Scrolls' }));

        expect(await screen.findByRole('region', { name: 'Scrolls' })).toBeInTheDocument();
        expect(visible('Compare')).toBeNull();
        expect(screen.getByTestId('search')).toHaveTextContent('side=scrolls');
    });

    test('Compare after Scrolls returns the Compare region and the switcher still works', async () => {
        await renderPhone('/analyze?l=1.1&r=40.1&side=scrolls');
        const switcher = screen.getByRole('navigation', { name: 'Panels' });
        await click(within(switcher).getByRole('button', { name: 'Compare' }));
        await screen.findByRole('region', { name: 'Scrolls' });

        const toggles = screen.getAllByRole('button', { name: 'Compare' });
        await click(toggles.find(button => !switcher.contains(button)));

        expect(await screen.findByRole('region', { name: 'Compare' })).toBeInTheDocument();
        expect(visible('Scrolls')).toBeNull();
        expect(screen.getByTestId('search')).not.toHaveTextContent('side=scrolls');

        await click(within(switcher).getByRole('button', { name: 'Notes' }));
        expect(visible('Notes')).toBeInTheDocument();
        expect(visible('Compare')).toBeNull();
    });
});
