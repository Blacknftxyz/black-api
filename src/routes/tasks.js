const express = require('express');
const { pool } = require('../db/pool');

const router = express.Router();

router.get('/tasks', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, type, title, description, url, config, required, position
       FROM tasks
       WHERE active = TRUE
       ORDER BY position ASC, id ASC`
    );
    res.json({ tasks: result.rows });
  } catch (err) {
    console.error('Failed to list active tasks', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
