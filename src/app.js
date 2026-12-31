const express = require('express');
const bodyParser = require('body-parser');
const dotenv = require('dotenv');
const path = require('path');
const session = require('express-session');
const cors = require('cors');

const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/user');
const bookRoutes = require('./routes/books');
const chapterRoutes = require('./routes/chapter');
const noteRoutes = require('./routes/notes');
const referenceRoutes = require('./routes/references');
const ideaRoutes = require('./routes/ideas');
const topicRoutes = require('./routes/topics');
const chapterIdeaRoutes = require('./routes/chapterIdeas');
const searchRoutes = require('./routes/search');
const pinRoutes = require('./routes/pins');
const { createBourneRouter } = require('./routes/bourne');
const { createApiKeysRouter } = require('./routes/apiKeys');
const { createScrollsRouter } = require('./routes/scrolls');
const { createAgentRouter } = require('./routes/agent');
// TODO: Import additional route files here as you build out the app:
//   const itemRoutes = require('./routes/item');

const isAuth = require('./middleware/isAuth');
const isReadKey = require('./middleware/isReadKey');

dotenv.config();

const app = express();

// Behind nginx: without this Express sees the connection as plain HTTP and
// would never set the `secure: true` session cookie below.
app.set('trust proxy', 1);

// Allow requests from the React dev server.
// In production the server serves the built React app directly, so CORS
// is only needed during development.
app.use(cors({
    origin: process.env.CLIENT_URL || 'http://localhost:3000',
    credentials: true,
}));

// JSON escaping can grow a text at the 65,535-byte cap up to six times, well
// past the parser's 100kb default.
app.use(bodyParser.json({ limit: '1mb' }));

// Session is used by OAuth strategies (e.g. passport-google-oauth20).
// If you're not adding OAuth, you can remove this block.
app.use(session({
    // TODO: SESSION_SECRET must be set in .env
    secret: process.env.SESSION_SECRET || 'TODO_replace_with_strong_secret',
    resave: false,
    saveUninitialized: false,
    cookie: {
        secure: process.env.NODE_ENV === 'production',
        httpOnly: true,
        maxAge: 24 * 60 * 60 * 1000,
    },
}));

// ── Public routes (no auth required) ────────────────────────────────────────
app.use('/api/auth', authRoutes);

// ── Protected routes (JWT required via isAuth middleware) ────────────────────
// All routes mounted after isAuth will require a valid Bearer token.
app.use('/api/user', isAuth, userRoutes);

// Scripture reads. The build plan fixes these paths as /api/books and
// /api/chapter/:bookId/:chapter, so each gets its own top-level mount rather
// than sharing a prefix.
app.use('/api/books', isAuth, bookRoutes);
app.use('/api/chapter', isAuth, chapterRoutes);

// Notes and their scripture anchors. A reference is addressed by its own id at
// the top level (DELETE /api/references/:id), so it gets its own mount rather
// than nesting under /api/notes.
app.use('/api/notes', isAuth, noteRoutes);
app.use('/api/references', isAuth, referenceRoutes);

// The two tiers above notes. Each owns its own link table endpoint —
// PUT /api/notes/:id/ideas and PUT /api/ideas/:id/topics — because a link set
// is always replaced whole, from the tier that holds the multi-select.
app.use('/api/ideas', isAuth, ideaRoutes);
app.use('/api/topics', isAuth, topicRoutes);

// The ideas the Analyze panel has imported into a chapter.
app.use('/api/chapter-ideas', isAuth, chapterIdeaRoutes);

// One search across all four tiers. Its own mount rather than a query on any of
// the lists above: those answer questions about one chapter or one tier, and
// "where does this word appear at all?" is a question about the whole app.
app.use('/api/search', isAuth, searchRoutes);

// The Thoughts page's pinned set.
app.use('/api/pins', isAuth, pinRoutes);

// Bourne's read-only API, behind its own static key rather than a JWT.
app.use('/api/bourne', isReadKey, createBourneRouter());

// Scrolls: the site's side behind a JWT, the AI's side behind a per-user API
// key checked inside the agent router, so it takes no isAuth.
app.use('/api/keys', isAuth, createApiKeysRouter());
app.use('/api/scrolls', isAuth, createScrollsRouter());
app.use('/api/agent', createAgentRouter());
// TODO: Add more protected route groups here:
//   app.use('/api/items', isAuth, itemRoutes);

const notFound = (req, res) => {
    console.error(`404: ${req.method} ${req.originalUrl}`);
    res.status(404).json({ error: 'Endpoint not found' });
};

// Anything left under /api is unknown; without this an unknown GET would get
// the React page from the catch-all below.
app.use('/api', notFound);

// ── Serve the built React app in production ──────────────────────────────────
// During development `npm run dev` runs the React dev server separately.
app.use(express.static(path.join(__dirname, 'client/build')));

// Catch-all: send any unmatched GET to the React app so client-side routing works.
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'client/build', 'index.html'));
});

// ── 404 handler ──────────────────────────────────────────────────────────────
app.use(notFound);

module.exports = app;
