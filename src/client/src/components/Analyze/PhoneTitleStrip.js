import React from 'react';

// A slim see-through strip over the page: what the visible panel is showing.
// The profile icon is fixed into its right-hand room (see Analyze.css).
export default function PhoneTitleStrip({ title }) {
    return <header className="analyze-phone-strip">{title}</header>;
}
