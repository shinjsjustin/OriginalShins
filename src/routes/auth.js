const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db/db');
const { MIN_ACCESS_LEVEL } = require('../lib/access');
const { createLoginLimiter } = require('../lib/loginLimit');

// bcrypt hash of a throwaway string, at the same cost register uses.
const DUMMY_HASH = '$2a$10$18PGIHXg1njcI/dNHa3QKOVp8wAs/xv9ziTt4jZMKPDZhjngM.F96';

const createAuthRouter = ({ limiter = createLoginLimiter() } = {}) => {
    const router = express.Router();

    // POST /api/auth/register
    // Creates a new admin/user account.
    // Body: { name, email, password }
    // Returns 201 on success, 409 if email already exists.
    router.post('/register', async (req, res) => {
        const { name, email, password } = req.body;

        if (!name || !email || !password) {
            return res.status(400).json({ error: 'name, email, and password are required' });
        }

        try {
            // Check for existing account
            // TODO: Replace "admin" with your actual users table name
            const [rows] = await db.execute('SELECT id FROM admin WHERE email = ?', [email]);

            if (rows.length > 0) {
                return res.status(409).json({ error: 'An account with that email already exists' });
            }

            const hashedPassword = await bcrypt.hash(password, 10);

            // TODO: Adjust columns to match your schema.
            //   access_level: new registrations default to 1 (approved).
            const [result] = await db.execute(
                `INSERT INTO admin (name, email, password, access_level) VALUES (?, ?, ?, ?)`,
                [name, email, hashedPassword, 1]
            );

            res.status(201).json({ id: result.insertId, name, email });
        } catch (err) {
            console.error('Register error:', err);
            res.status(500).json({ error: 'An error occurred during registration' });
        }
    });

    // POST /api/auth/login
    // Validates credentials and returns a signed JWT.
    // Body: { email, password }
    // Returns 200 + { token } on success.
    router.post('/login', async (req, res) => {
        const { email, password } = req.body;

        if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
            return res.status(400).json({ error: 'email and password are required' });
        }

        // Counted as a failure unless released, so parallel guesses cannot pass the limit.
        const { retryAfter, release } = limiter.take(req.ip);
        if (retryAfter !== undefined) {
            res.set('Retry-After', String(retryAfter));
            return res.status(429).json({ error: 'Too many failed logins. Try again in a few minutes.' });
        }

        try {
            // TODO: Replace "admin" with your actual users table name
            const [rows] = await db.execute('SELECT * FROM admin WHERE email = ?', [email]);
            const user = rows[0];

            // Compare even with no account, so the time does not tell which emails exist.
            const isValidPassword = await bcrypt.compare(password, user ? user.password : DUMMY_HASH);
            if (!user || !isValidPassword) {
                return res.status(401).json({ error: 'Wrong email or password.' });
            }
            release();

            if (!(user.access_level >= MIN_ACCESS_LEVEL)) {
                return res.status(403).json({ error: 'This account does not have access.' });
            }

            // TODO: JWT_SECRET must be set in .env
            // TODO: Add/remove JWT payload fields to match your user schema
            const token = jwt.sign(
                { email: user.email, id: user.id, access: user.access_level },
                process.env.JWT_SECRET,
                { expiresIn: '8h' }
            );

            res.status(200).json({ message: 'Login successful', token });
        } catch (err) {
            release();
            console.error('Login error:', err);
            res.status(500).json({ error: 'An error occurred during login' });
        }
    });

    return router;
};

module.exports = createAuthRouter();
module.exports.createAuthRouter = createAuthRouter;
