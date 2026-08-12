const express = require('express');
const helmet = require('helmet');
const cors = require('cors');

const { generalLimiter } = require('./middleware/rateLimiters');
const healthRouter = require('./routes/health');
const submissionsRouter = require('./routes/submissions');
const tasksRouter = require('./routes/tasks');
const adminRouter = require('./routes/admin');

function createApp() {
  const app = express();

  if (process.env.TRUST_PROXY === 'true') {
    // Render's ingress chain is Cloudflare -> Render's internal proxy -> this
    // container, i.e. 3 hops between the real client and req.socket — verified
    // directly against production X-Forwarded-For values. `1` (a single hop)
    // under-trusted the chain and resolved req.ip to Render's own shared
    // internal address for every request, which is what broke rate limiting.
    app.set('trust proxy', 3);
  }

  const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    helmet({
      contentSecurityPolicy: false,
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error('Not allowed by CORS'));
      },
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    })
  );

  app.use(express.json({ limit: '10kb' }));
  app.use(generalLimiter);

  app.use('/api', healthRouter);
  app.use('/api', submissionsRouter);
  app.use('/api', tasksRouter);
  app.use('/api/admin', adminRouter);

  app.use((req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err && err.message === 'Not allowed by CORS') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

module.exports = { createApp };
