const express = require('express');
const { pool } = require('../db/pool');
const { normalizeWalletAddress } = require('../lib/wallet');
const { submitLimiter } = require('../middleware/rateLimiters');

const router = express.Router();

const UNIQUE_VIOLATION = '23505';

router.post('/submit', submitLimiter, async (req, res) => {
  const { walletAddress, followedX } = req.body ?? {};

  const wallet = normalizeWalletAddress(walletAddress);
  if (!wallet) {
    return res.status(400).json({ error: 'Invalid EVM wallet address' });
  }

  if (followedX !== true) {
    return res.status(400).json({ error: 'You must complete the X follow step first' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO submissions (wallet_address, followed_x)
       VALUES ($1, TRUE)
       RETURNING wallet_address, followed_x, submitted_at`,
      [wallet]
    );
    return res.status(201).json({ ok: true, submission: result.rows[0] });
  } catch (err) {
    if (err.code === UNIQUE_VIOLATION) {
      return res.status(409).json({ error: 'This wallet has already been submitted' });
    }
    console.error('Failed to insert submission', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
