import { act, renderHook } from '@testing-library/react';
import useThoughtsData, { groupPairs } from './useThoughtsData';
import { LINK_HINTS } from './linkRules';

const topic = (id) => ({ itemType: 'topic', itemId: id });
const idea = (id) => ({ itemType: 'idea', itemId: id });
const note = (id) => ({ itemType: 'note', itemId: id });

// Every group as "<endpoint> <ids>", which is what actually goes over the wire.
const describeGroups = ({ groups }) => groups.map(group =>
    `${group.target.linkPath(group.itemId)} ${group.target.idsKey}=[${group.partnerIds}]`);

describe('groupPairs', () => {
    test('a note under an idea writes the note-ideas set', () => {
        // Arrange / Act
        const grouped = groupPairs([[idea(7), note(9)]]);

        // Assert
        expect(describeGroups(grouped)).toEqual(['/notes/9/ideas ideaIds=[7]']);
    });

    test('a note under a topic writes the note-topics set', () => {
        const grouped = groupPairs([[topic(4), note(9)]]);

        expect(describeGroups(grouped)).toEqual(['/notes/9/topics topicIds=[4]']);
    });

    test('a note under both writes two sets, not one that clobbers the other', () => {
        // Arrange — exactly what evaluateLink emits for a three-tier selection
        const pairs = [
            [topic(4), idea(7)],
            [topic(4), note(9)],
            [idea(7), note(9)],
        ];

        // Act
        const grouped = groupPairs(pairs);

        // Assert
        expect(describeGroups(grouped).sort()).toEqual([
            '/ideas/7/topics topicIds=[4]',
            '/notes/9/ideas ideaIds=[7]',
            '/notes/9/topics topicIds=[4]',
        ]);
    });

    test('two parents of one child collapse into a single write', () => {
        const grouped = groupPairs([[topic(4), note(9)], [topic(5), note(9)]]);

        expect(describeGroups(grouped)).toEqual(['/notes/9/topics topicIds=[4,5]']);
    });

    test('refuses an upward pair', () => {
        expect(groupPairs([[note(9), topic(4)]]).error).toBe(LINK_HINTS.unknownType);
    });

    test('refuses an empty list', () => {
        expect(groupPairs([]).error).toBe(LINK_HINTS.empty);
    });
});

describe('a failed save', () => {
    afterEach(() => {
        jest.resetAllMocks();
    });

    // The book stays unknown, so the only request is the write itself.
    const failWith = async (status, save) => {
        global.fetch = jest.fn().mockResolvedValue({ ok: false, status });
        const { result } = renderHook(() => useThoughtsData(null, null));
        await act(async () => {
            await save(result.current);
        });
        return result;
    };

    test.each([
        [401, 'Your login expired. Your text is kept in this tab. Log in again and open this note to get it back.', true],
        [409, 'This note changed on another device. Copy your text, reload the note, then add it back.', false],
        [500, 'The server ran into a problem. Please try again.', false],
    ])('of a note answered %i says what happened to the text', async (status, message, needsLogin) => {
        const result = await failWith(status, data => data.updateNote(9, { body: 'b' }));

        expect(result.current.actionError).toBe(message);
        expect(result.current.needsLogin).toBe(needsLogin);
    });

    test('of an idea keeps the ordinary message and offers no log in', async () => {
        const result = await failWith(401, data => data.updateIdea(7, { body: 'b' }));

        expect(result.current.actionError).toBe('Your session has expired. Please log in again.');
        expect(result.current.needsLogin).toBe(false);
    });

    test('that was dismissed offers no log in', async () => {
        const result = await failWith(401, data => data.updateNote(9, { body: 'b' }));

        act(() => result.current.dismissActionError());

        expect(result.current.needsLogin).toBe(false);
        expect(result.current.actionError).toBe('');
    });
});
