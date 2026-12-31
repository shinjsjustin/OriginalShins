import React, { useCallback, useState } from 'react';
import PinnedItem from './PinnedItem';
import ConfirmButton from './ConfirmButton';
import { evaluateLink } from './linkRules';
import usePhoneLayout from '../Analyze/usePhoneLayout';

// The right-docked pinned panel: the list of what the reader has pinned, the
// two things they can do to a selection of it, and the page's only editing
// surface.
//
// ── The collapse is the Analyze pattern, in this page's clothes ────────────
//
// Analyze's CollapseTab and PanelSpine settled how a side panel gets out of the
// way: a small tab in the panel's OUTER top corner whose arrow points the way
// the panel travels, and, once it is gone, a spine — the whole of it the
// control, turned on its end like a book back on a shelf, with the arrow
// pointing back toward the centre in the same corner it was pressed in. That
// behaviour is copied here exactly, including which way each arrow points.
//
// What is not copied is the class names, and so not the components. Those carry
// `analyze-` classes whose rules live in Analyze.css, scoped to `.analyze-page`
// and sized in that page's local custom properties (`--analyze-spine-width`
// among them). Rendered here they would resolve to nothing at all — a spine
// with no width — so this page states the same shape in its own tokens rather
// than importing another page's stylesheet to borrow six lines from it.
//
// ── One selection, one authority on what may be done with it ───────────────
//
// Unpin needs nothing but the selection. Link needs to know whether the
// selection spans two adjacent tiers, and if so which items pair with which —
// and that question is answered in exactly one place, linkRules.evaluateLink.
// The button's `disabled`, the hint under it and the pairs the click sends are
// three reads of ONE call, made here on every render. Nothing in this file
// counts tiers or knows that a note goes under an idea.

export const PANEL_LABEL = 'Pinned';

export const EMPTY_MESSAGE = 'Nothing pinned yet. Pin a topic, idea or note on the canvas to edit it here.';

// Shown when the page could not load the book it is scoped to. Without that
// list there is nothing to tell this book's pins from another's, so the panel
// shows them all — and says so, because a list that is usually one book's and
// is silently every book's would be the panel misrepresenting itself.
export const UNSCOPED_MESSAGE = 'This book could not be loaded, so these are your pins from every book.';

// Clear is the one control in this panel that is NOT scoped to the book the
// page is showing, and its words are where that is said. See the button below.
export const CLEAR_LABEL = 'Clear all books';

export const CLEAR_QUESTION = 'Unpin everything, in every book?';

export const CLEAR_CONFIRM_LABEL = 'Unpin all books';

// Expanded, the arrow points away from the centre — the direction the panel
// travels when it closes. Collapsed, it points back: press it and the panel
// comes back. Right-docked, so these are Analyze's `right` arrows.
export const COLLAPSE_ARROW = '▶';
export const EXPAND_ARROW = '◀';

// On a phone the panel has the row to itself, so it fills it.
const PHONE_PANEL_STYLE = Object.freeze({ flex: '1 1 auto' });

const keyOf = (pin) => `${pin.itemType}:${pin.itemId}`;

const countLabel = (count) => `${count} selected`;

// usePins' writes answer `false`, and linkPairs answers `null`, when nothing
// landed. Either way the selection stays put so the reader can try again with
// the same items still in hand.
const succeeded = (result) => result !== false && result !== null;

/**
 * @param pins       the pins to show, in pin order — the page hands over the
 *                   ones whose item is in the book it is drawing
 * @param pinnedElsewhere  how many pins the reader has that are NOT in `pins`,
 *                   because they belong to another book. Clear reaches them,
 *                   so it is enabled for them — see the button.
 * @param isBookScoped  whether `pins` is the book's or every book's. False when
 *                   the page failed to load the book it is scoped to.
 * @param isLoading  what this panel holds is not yet known
 * @param isCollapsed  shown as the spine; the page holds it, because on a phone
 *                   the canvas and this panel take turns
 * @param onCollapsedChange  (isCollapsed) -> the tab or the spine was pressed
 * @param onUnpin    (items) -> usePins.unpinMany
 * @param onClear    () -> usePins.clearPins
 * @param onLink     (pairs) -> useThoughtsData.linkPairs
 * @param onSave     (pin, changes) -> the edit form's save
 * @param onDelete   (pin) -> the edit form's delete
 * @param onDismissError  () -> the form closed, so its failed write is over
 */
const PinnedPanel = ({
    pins,
    pinnedElsewhere = 0,
    isBookScoped = true,
    isLoading = false,
    isCollapsed,
    onCollapsedChange,
    onUnpin,
    onClear,
    onLink,
    onSave,
    onDelete,
    onDismissError,
}) => {
    const isPhone = usePhoneLayout();
    const [selectedKeys, setSelectedKeys] = useState([]);
    const [editingKey, setEditingKey] = useState(null);

    // Derived from `pins` rather than held as its own list of items, which is
    // what keeps a selection honest across an unpin, a delete or a reload: a
    // key naming a row that is no longer here simply selects nothing.
    const selectedItems = pins.filter(pin => selectedKeys.includes(keyOf(pin)));

    const toggleSelect = useCallback((pin) => {
        const key = keyOf(pin);
        setSelectedKeys(previous => (previous.includes(key)
            ? previous.filter(existing => existing !== key)
            : [...previous, key]));
    }, []);

    const clearSelection = useCallback(() => setSelectedKeys([]), []);

    // One call, three uses: the button's state, the hint, and the writes.
    const { canLink, reason, pairs } = evaluateLink(selectedItems);

    const handleUnpin = async () => {
        if (succeeded(await onUnpin(selectedItems))) {
            clearSelection();
        }
    };

    const handleLink = async () => {
        if (succeeded(await onLink(pairs))) {
            clearSelection();
        }
    };

    // Clearing the pins clears what was selected among them by definition, and
    // leaves no row open as a form.
    const handleClear = () => {
        clearSelection();
        setEditingKey(null);
        onClear();
    };

    if (isCollapsed) {
        return (
            <button
                type="button"
                className="thoughts-spine"
                onClick={() => onCollapsedChange(false)}
                aria-label={`Show ${PANEL_LABEL}`}
                title={`Show ${PANEL_LABEL}`}
            >
                <span className="thoughts-spine-arrow" aria-hidden="true">{EXPAND_ARROW}</span>
                <span className="thoughts-spine-text">
                    <span className="thoughts-spine-label">{PANEL_LABEL}</span>
                    <span className="thoughts-spine-caption">{pins.length}</span>
                </span>
            </button>
        );
    }

    return (
        <aside
            className="thoughts-panel"
            aria-label={PANEL_LABEL}
            style={isPhone ? PHONE_PANEL_STYLE : undefined}
        >
            <header className="thoughts-panel-header">
                <h2 className="thoughts-panel-title">{PANEL_LABEL} ({pins.length})</h2>

                {/* Deliberately wider than the list above it. `onClear` is
                    DELETE /api/pins/all, which unpins every pin the reader
                    has in every book — a book-scoped clear would mean a
                    book-scoped pins API, and widening /api/pins is a stated
                    non-goal. So the scope lives in the words instead: a
                    reader looking at "Pinned (1)" is told, before they
                    answer, that this reaches further than the one row they
                    can see. Do not narrow these back to the shown list
                    without narrowing the write too.

                    Enabled on `pinnedElsewhere` as well for the same reason:
                    pins hidden by the book filter are still pins, and a
                    control that claims every book must be able to reach a
                    book the reader is not looking at. */}
                <ConfirmButton
                    label={CLEAR_LABEL}
                    question={CLEAR_QUESTION}
                    confirmLabel={CLEAR_CONFIRM_LABEL}
                    disabled={pins.length === 0 && pinnedElsewhere === 0}
                    onConfirm={handleClear}
                />

                {/* The tab sits in the row rather than over it, so it can never
                    land on the heading however long the count runs. */}
                <button
                    type="button"
                    className="thoughts-collapse-tab"
                    onClick={() => onCollapsedChange(true)}
                    aria-label={`Hide ${PANEL_LABEL}`}
                    title={`Hide ${PANEL_LABEL}`}
                >
                    <span aria-hidden="true">{COLLAPSE_ARROW}</span>
                </button>
            </header>

            {/* Above the list, not beside the selected rows: a selection can run
                past the fold, and the reader who scrolled down to check a fifth
                row must not have to scroll back up to act on it. */}
            {selectedItems.length > 0 && (
                <div className="thoughts-selection-actions">
                    <span className="thoughts-selection-count">
                        {countLabel(selectedItems.length)}
                    </span>

                    <button
                        type="button"
                        className="thoughts-panel-button"
                        onClick={handleUnpin}
                    >
                        Unpin
                    </button>

                    <button
                        type="button"
                        className="thoughts-panel-button thoughts-panel-button--primary"
                        disabled={!canLink}
                        onClick={handleLink}
                    >
                        Link
                    </button>

                    <button
                        type="button"
                        className="thoughts-panel-button"
                        onClick={clearSelection}
                    >
                        Clear selection
                    </button>

                    {/* linkRules' own words. A disabled control provokes exactly
                        one question, and this is the answer to it. */}
                    {!canLink && <p className="thoughts-selection-hint">{reason}</p>}
                </div>
            )}

            <div className="thoughts-panel-body">
                {!isBookScoped && <p className="thoughts-message">{UNSCOPED_MESSAGE}</p>}

                {isLoading && <p className="thoughts-message">Loading pins…</p>}

                {!isLoading && pins.length === 0 && (
                    <p className="thoughts-message">{EMPTY_MESSAGE}</p>
                )}

                {pins.map(pin => (
                    <PinnedItem
                        key={keyOf(pin)}
                        pin={pin}
                        isSelected={selectedKeys.includes(keyOf(pin))}
                        isEditing={editingKey === keyOf(pin)}
                        onToggleSelect={toggleSelect}
                        onStartEdit={() => setEditingKey(keyOf(pin))}
                        onCancelEdit={() => {
                            setEditingKey(null);
                            onDismissError();
                        }}
                        onSave={onSave}
                        onDelete={async (deleted) => {
                            if (succeeded(await onDelete(deleted))) {
                                setEditingKey(null);
                            }
                        }}
                    />
                ))}
            </div>
        </aside>
    );
};

export default PinnedPanel;
