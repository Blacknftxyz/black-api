const express = require('express');
const { pool } = require('../db/pool');
const { adminAuth } = require('../middleware/adminAuth');
const { adminLimiter } = require('../middleware/rateLimiters');
const { rowsToCsv } = require('../lib/csv');
const adminTasksRouter = require('./adminTasks');

const router = express.Router();

router.use(adminLimiter, adminAuth);

router.use('/tasks', adminTasksRouter);

router.get('/wallets', async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 500, 5000);
  const offset = Math.max(Number(req.query.offset) || 0, 0);

  try {
    const result = await pool.query(
      `SELECT id, wallet_address, followed_x, submitted_at
       FROM submissions
       ORDER BY submitted_at DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    const countResult = await pool.query('SELECT COUNT(*)::int AS total FROM submissions');
    res.json({ total: countResult.rows[0].total, count: result.rows.length, wallets: result.rows });
  } catch (err) {
    console.error('Failed to list submissions', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/export', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, wallet_address, followed_x, submitted_at
       FROM submissions
       ORDER BY submitted_at ASC`
    );
    const rows = result.rows.map((row) => ({ ...row, submitted_at: row.submitted_at.toISOString() }));
    const csv = rowsToCsv(rows, ['id', 'wallet_address', 'followed_x', 'submitted_at']);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="black-submissions.csv"');
    res.status(200).send(csv);
  } catch (err) {
    console.error('Failed to export submissions', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
