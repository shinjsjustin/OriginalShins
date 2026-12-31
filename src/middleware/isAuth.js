const jwt = require('jsonwebtoken');
const { MIN_ACCESS_LEVEL, findAccessLevel } = require('../lib/access');

const denyAccess = (res) =>
    res.status(403).json({ message: 'Access denied', code: 'access_denied' });

// Validates the Bearer JWT on every protected request, then checks the account's
// current level in the database; the level inside the token is never trusted.
// Attaches the decoded payload to req.user so route handlers can read it.
const isAuth = (req, res, next) => {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        return res.status(401).json({ message: 'Token is NULL' });
    }

    // TODO: JWT_SECRET must be set in .env
    jwt.verify(token, process.env.JWT_SECRET, async (err, user) => {
        if (err) {
            // 401 means "log in again"; every other bad token stays 403.
            const status = err.name === 'TokenExpiredError' ? 401 : 403;
            return res.status(status).json({ message: 'Token is INVALID' });
        }
        if (!Number.isInteger(user.id) || user.id <= 0) {
            return denyAccess(res);
        }

        let level;
        try {
            level = await findAccessLevel(user.id);
        } catch (lookupError) {
            console.error('Access level lookup failed:', lookupError);
            return res.status(500).json({ message: 'Could not check access' });
        }
        // A missing account has a null level, which is below the minimum too.
        if (!(level >= MIN_ACCESS_LEVEL)) {
            return denyAccess(res);
        }

        req.user = user;
        next();
    });
};

module.exports = isAuth;
