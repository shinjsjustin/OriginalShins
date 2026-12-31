import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import PinnedItem from './PinnedItem';
import { readNoteDraft, writeNoteDraft } from '../../config/noteDrafts';

// The pinned note form's drafts: what is kept, what is sent, and when the kept
// text is dropped.

const STAMP = '2026-03-05T12:00:00.000Z';
const OLDER_STAMP = '2026-03-04T09:00:00.000Z';

const DETAILS = {
    note: { id: 3, title: 'Title', body: 'Body', updatedAt: STAMP },
    idea: { id: 3, title: 'Title', body: 'Body', updatedAt: STAMP },
    topic: { id: 3, name: 'Name', description: 'Description', updatedAt: STAMP },
};

// An unsigned JWT with an id: drafts are stored per user.
const TOKEN = [{ alg: 'HS256' }, { id: 7 }]
    .map(part => btoa(JSON.stringify(part)))
    .concat('signature')
    .join('.');

beforeEach(() => {
    localStorage.setItem('token', TOKEN);
    global.fetch = jest.fn(url => {
        const kind = /\/(note|idea|topic)s\/3$/.exec(url)[1];
        return Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ [kind]: DETAILS[kind] }),
        });
    });
});

afterEach(() => {
    jest.resetAllMocks();
    localStorage.clear();
    sessionStorage.clear();
});

const openForm = async ({ itemType = 'note', onSave = jest.fn().mockResolvedValue({ id: 3 }) } = {}) => {
    const onCancel = jest.fn();
    let unmount;
    await act(async () => {
        ({ unmount } = render(
            <PinnedItem
                pin={{ itemType, itemId: 3, title: 'Title' }}
                isEditing
                onToggleSelect={jest.fn()}
                onStartEdit={jest.fn()}
                onCancelEdit={onCancel}
                onSave={onSave}
                onDelete={jest.fn()}
            />
        ));
    });
    return { onSave, onCancel, unmount };
};

const type = (label, value) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

const press = async (name) => {
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name }));
    });
};

const BODY = 'Body (markdown)';

describe('note drafts in the pinned form', () => {
    test('each keystroke stores the text with the stamp it began from', async () => {
        await openForm();

        type(BODY, 'Typed');

        expect(readNoteDraft(3)).toEqual({ title: 'Title', body: 'Typed', updatedAt: STAMP });
    });

    test('a stored draft is shown, and saved with its own stamp', async () => {
        writeNoteDraft(3, { title: 'Title', body: 'Kept text', updatedAt: OLDER_STAMP });
        const { onSave } = await openForm();

        expect(screen.getByLabelText(BODY)).toHaveValue('Kept text');
        await press('Save');

        expect(onSave).toHaveBeenCalledWith(
            expect.anything(), { body: 'Kept text', updatedAt: OLDER_STAMP }
        );
    });

    test('a successful save clears the draft and closes', async () => {
        const { onCancel } = await openForm();
        type(BODY, 'Typed');

        await press('Save');

        expect(readNoteDraft(3)).toBeNull();
        expect(onCancel).toHaveBeenCalled();
    });

    test('a failed save keeps the draft and the typed text', async () => {
        const { onCancel } = await openForm({ onSave: jest.fn().mockResolvedValue(null) });
        type(BODY, 'Typed');

        await press('Save');

        expect(readNoteDraft(3).body).toBe('Typed');
        expect(screen.getByLabelText(BODY)).toHaveValue('Typed');
        expect(onCancel).not.toHaveBeenCalled();
    });

    test('a second press while the first is in flight sends nothing more', async () => {
        const { onSave } = await openForm({ onSave: jest.fn(() => new Promise(() => {})) });
        type(BODY, 'Typed');

        await press('Save');
        await press('Save');

        expect(onSave).toHaveBeenCalledTimes(1);
    });

    test('saving text that matches the loaded note clears the draft and sends nothing', async () => {
        writeNoteDraft(3, { title: 'Title', body: 'Body', updatedAt: OLDER_STAMP });
        const { onSave, onCancel } = await openForm();

        await press('Save');

        expect(onSave).not.toHaveBeenCalled();
        expect(readNoteDraft(3)).toBeNull();
        expect(onCancel).toHaveBeenCalled();
    });

    test('Cancel clears the draft', async () => {
        const { onCancel } = await openForm();
        type(BODY, 'Typed');

        await press('Cancel');

        expect(readNoteDraft(3)).toBeNull();
        expect(onCancel).toHaveBeenCalled();
    });

    test.each([
        ['idea', 'Title', { title: 'Typed' }],
        ['topic', 'Name', { name: 'Typed' }],
    ])('an %s sends no updatedAt and leaves a note draft alone', async (itemType, label, changes) => {
        writeNoteDraft(3, { title: 'Title', body: 'Kept text', updatedAt: OLDER_STAMP });
        const { onSave } = await openForm({ itemType });

        type(label, 'Typed');
        await press('Save');

        expect(onSave).toHaveBeenCalledWith(expect.anything(), changes);
        expect(readNoteDraft(3).body).toBe('Kept text');
    });
});

describe('typing while a save runs', () => {
    const NEW_STAMP = '2026-03-05T13:00:00.000Z';

    // The first save waits for answer(); later ones resolve at once.
    const openHeldForm = async (itemType) => {
        let release;
        const onSave = jest.fn()
            .mockImplementationOnce(() => new Promise(resolve => { release = resolve; }))
            .mockResolvedValue({ ...DETAILS[itemType], updatedAt: NEW_STAMP });
        const view = await openForm({ itemType, onSave });
        const answer = saved => act(async () => { release(saved); });
        return { ...view, answer };
    };

    test('a note stays open with the newer text, and the next Save sends the new stamp', async () => {
        const { onSave, onCancel, answer } = await openHeldForm('note');
        type(BODY, 'Sent');
        await press('Save');
        type(BODY, 'Later');

        await answer({ id: 3, title: 'Title', body: 'Sent', updatedAt: NEW_STAMP });

        expect(onCancel).not.toHaveBeenCalled();
        expect(screen.getByLabelText(BODY)).toHaveValue('Later');
        expect(readNoteDraft(3)).toEqual({ title: 'Title', body: 'Later', updatedAt: NEW_STAMP });

        await press('Save');

        expect(onSave).toHaveBeenLastCalledWith(
            expect.anything(), { body: 'Later', updatedAt: NEW_STAMP }
        );
        expect(onCancel).toHaveBeenCalled();
    });

    test.each([
        ['idea', 'Title', 'title'],
        ['topic', 'Name', 'name'],
    ])('an %s compares later changes with the saved item', async (itemType, label, field) => {
        const original = DETAILS[itemType][field];
        const { onSave, onCancel, answer } = await openHeldForm(itemType);
        type(label, 'Sent');
        await press('Save');
        type(label, original);

        await answer({ ...DETAILS[itemType], [field]: 'Sent' });

        expect(onCancel).not.toHaveBeenCalled();
        expect(screen.getByLabelText(label)).toHaveValue(original);

        await press('Save');

        expect(onSave).toHaveBeenLastCalledWith(expect.anything(), { [field]: original });
    });

    test('text restored to what was sent closes as usual', async () => {
        const { onCancel, answer } = await openHeldForm('note');
        type(BODY, 'Sent');
        await press('Save');
        type(BODY, 'Later');
        type(BODY, 'Sent');

        await answer({ id: 3, title: 'Title', body: 'Sent', updatedAt: NEW_STAMP });

        expect(onCancel).toHaveBeenCalled();
        expect(readNoteDraft(3)).toBeNull();
    });

    test('a form closed during the save closes nothing, and its draft is restamped', async () => {
        const { onCancel, answer, unmount } = await openHeldForm('note');
        type(BODY, 'Sent');
        await press('Save');
        type(BODY, 'Later');
        unmount();

        await answer({ id: 3, title: 'Title', body: 'Sent', updatedAt: NEW_STAMP });

        expect(onCancel).not.toHaveBeenCalled();
        expect(readNoteDraft(3)).toEqual({ title: 'Title', body: 'Later', updatedAt: NEW_STAMP });
    });
});
