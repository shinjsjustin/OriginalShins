// The account level is read per request, so lowering it takes effect at once.
const db = require('../db/db');

const MIN_ACCESS_LEVEL = 1;

const findAccessLevel = async (userId) => {
    const [rows] = await db.execute('SELECT access_level FROM admin WHERE id = ?', [userId]);
    return rows.length === 0 ? null : rows[0].access_level;
};

module.exports = { MIN_ACCESS_LEVEL, findAccessLevel };
