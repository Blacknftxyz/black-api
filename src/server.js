require('dotenv').config();

const { createApp } = require('./app');
const { pool } = require('./db/pool');

const port = process.env.PORT || 4001;
const app = createApp();

const server = app.listen(port, () => {
  console.log(`BLACK API listening on port ${port}`);
});

function shutdown(signal) {
  console.log(`${signal} received, shutting down gracefully`);
  server.close(async () => {
    try {
      await pool.end();
    } catch (err) {
      console.error('Error closing database pool', err);
    } finally {
      process.exit(0);
    }
  });

  setTimeout(() => {
    console.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
