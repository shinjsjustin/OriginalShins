import React, { useMemo, useRef } from 'react';
import PanelFooter from './PanelFooter';
import VerseRow from './VerseRow';
import PanelHeader from './PanelHeader';
import useChapter from './useChapter';
import { buildHighlightIndex } from './highlights';
import { isVerseSelected } from './selectionRuns';
import { describePosition } from './navigation';
import useReadingPlace from './useReadingPlace';

// One scripture panel: a chapter of text, its marks, and the footer that moves
// it.
//
// The panel is fully controlled — `position` comes from the URL and every move
// goes back out through `onChange` — so two of these on the page are
// independent by construction, with no shared state to keep in sync. The one
// thing they do share is `notesRevision`: every note write bumps it, and it is
// a fetch dependency here, so a note created in either panel repaints the marks
// in both.
//
// The verse selection is the page's, not the panel's: `selectedVerseIndexes`
// comes down and every click goes back up. The panel neither resolves a
// selection into references nor offers anything to do with one. Both moved to
// the page's selection tray, because a selection may span several chapters and
// a panel can only ever see the part of it that is on screen.
const ScripturePanel = ({
    label,
    isPrimary = false,
    collapse = null,
    isHidden = false,
    books,
    position,
    onChange,
    notesRevision,
    hoveredNoteId,
    onHoverNote,
    onOpenNote,
    selectedVerseIndexes,
    onToggleVerse,
    headerAction = null,
    pageScroll = false,
    showHeader = true,
    skipStored = false,
}) => {
    const bodyRef = useRef(null);
    const versesRef = useRef(null);

    const { bookId, chapter } = position;

    const { chapterData, isLoading, error } = useChapter(position, notesRevision);

    // The panel keeps its verses on screen while the same chapter refetches:
    // showing Loading would shrink the body and lose the reader's place.
    const isChapterLoaded = Boolean(chapterData)
        && chapterData.book.id === bookId
        && chapterData.chapter.number === chapter;
    // A new chapter starts at its first verse unless a place was kept for it;
    // a refetch of the marks keeps the place because the chapter key is unchanged.
    useReadingPlace({
        panel: label,
        chapterKey: `${bookId}.${chapter}`,
        isActive: !isHidden && isChapterLoaded,
        scrollerRef: pageScroll ? null : bodyRef,
        contentRef: versesRef,
        anchorAttr: 'data-verse-index',
        persist: true,
        skipStored,
    });
    const isShowingLoading = isLoading && !isChapterLoaded;

    // Expanding each reference across its verses once beats filtering the list
    // per verse, and it only has to be redone when the chapter payload changes.
    const highlightIndex = useMemo(
        () => buildHighlightIndex(chapterData ? chapterData.references : []),
        [chapterData]
    );

    const heading = describePosition(books, position);

    const panelClassName = [
        'analyze-panel',
        isPrimary ? 'analyze-panel--primary' : 'analyze-panel--side',
    ].join(' ');

    return (
        <section className={panelClassName} aria-label={label} hidden={isHidden}>
            {showHeader && (
                <PanelHeader label={label} title={heading} collapse={collapse}
                    action={headerAction}
                />
            )}

            <div className="analyze-panel-body" ref={bodyRef}>
                {error && (
                    <p className="analyze-message analyze-message--error" role="alert">
                        {error}
                    </p>
                )}

                {!error && isShowingLoading && (
                    <p className="analyze-message">Loading…</p>
                )}

                {!error && !isShowingLoading && chapterData && (
                    <div className="analyze-verses" ref={versesRef}>
                        {chapterData.verses.map(verse => (
                            <VerseRow
                                key={verse.id}
                                verse={verse}
                                highlightIndex={highlightIndex}
                                hoveredNoteId={hoveredNoteId}
                                isSelected={isVerseSelected(selectedVerseIndexes, verse.verseIndex)}
                                onToggleVerse={onToggleVerse}
                                onHoverNote={onHoverNote}
                                onOpenNote={onOpenNote}
                            />
                        ))}
                    </div>
                )}
            </div>

            <PanelFooter books={books} position={position} onChange={onChange} />
        </section>
    );
};

export default ScripturePanel;
