import { act, renderHook, waitFor } from '@testing-library/react';
import useNotes from './useNotes';
import { fetchJson } from '../../config/api';

jest.mock('../../config/api');

const chapterOne = { notes: [{ id: 1 }], unreferenced: [{ id: 2 }] };
const chapterTwo = { notes: [{ id: 3 }], unreferenced: [] };

beforeEach(() => {
    fetchJson.mockReset();
});

test('is loading on arrival until the first answer', async () => {
    fetchJson.mockResolvedValue(chapterOne);
    const { result } = renderHook(() => useNotes({ bookId: 1, chapter: 1 }));

    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.notes).toEqual(chapterOne.notes);
});

test('keeps the lists and is not loading while a write refetches', async () => {
    fetchJson.mockResolvedValueOnce(chapterOne);
    const { result } = renderHook(() => useNotes({ bookId: 1, chapter: 1 }));
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    // The write succeeds; the refetch it triggers never answers.
    fetchJson.mockResolvedValueOnce({ note: { id: 9 } });
    fetchJson.mockImplementationOnce(() => new Promise(() => {}));
    await act(async () => { await result.current.createNote({ title: 'x' }); });

    await waitFor(() => expect(fetchJson).toHaveBeenCalledTimes(3));
    expect(result.current.isLoading).toBe(false);
    expect(result.current.notes).toEqual(chapterOne.notes);
    expect(result.current.unreferenced).toEqual(chapterOne.unreferenced);
});

test('is loading again when the chapter changes', async () => {
    fetchJson.mockResolvedValueOnce(chapterOne);
    const { result, rerender } = renderHook(
        ({ pos }) => useNotes(pos),
        { initialProps: { pos: { bookId: 1, chapter: 1 } } }
    );
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    fetchJson.mockResolvedValueOnce(chapterTwo);
    rerender({ pos: { bookId: 1, chapter: 2 } });
    expect(result.current.isLoading).toBe(true);

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.notes).toEqual(chapterTwo.notes);
});

test('stops loading when the first answer is an error', async () => {
    fetchJson.mockRejectedValueOnce(new Error('We could not find that.'));
    const { result } = renderHook(() => useNotes({ bookId: 1, chapter: 1 }));

    await waitFor(() => expect(result.current.error).toBe('We could not find that.'));
    expect(result.current.isLoading).toBe(false);
});
