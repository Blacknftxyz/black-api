const express = require('express');
const { pool } = require('../db/pool');

const router = express.Router();

router.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    const debug =
      req.query.debug === '1'
        ? {
            reqIp: req.ip,
            reqIps: req.ips,
            xForwardedFor: req.headers['x-forwarded-for'] ?? null,
            cfConnectingIp: req.headers['cf-connecting-ip'] ?? null,
            trueClientIp: req.headers['true-client-ip'] ?? null,
          }
        : undefined;
    res.status(200).json({ status: 'ok', db: 'connected', time: new Date().toISOString(), debug });
  } catch (err) {
    res.status(503).json({ status: 'error', db: 'unreachable' });
  }
});

module.exports = router;
