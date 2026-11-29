import React from 'react';

// A slim see-through strip over the page: what the visible panel is showing,
// and optionally one control after it. The title ellipsizes before the action
// gives up room. The profile icon is fixed into its right-hand room (see
// Analyze.css).
export default function PhoneTitleStrip({ title, action = null }) {
    return (
        <header className="analyze-phone-strip">
            <span className="analyze-phone-strip-title">{title}</span>
            {action}
        </header>
    );
}
