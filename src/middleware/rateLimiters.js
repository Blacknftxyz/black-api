const rateLimit = require('express-rate-limit');

// Render fronts every service with Cloudflare, then its own internal proxy, before
// reaching this container — `cf-connecting-ip` is Cloudflare's authoritative,
// unspoofable client-IP header (verified directly against production traffic).
// Falling back to req.ip covers local dev, where there's no Cloudflare in front.
function clientKey(req) {
  return req.headers['cf-connecting-ip'] || req.ip;
}

const generalLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: clientKey,
});

const submitLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many submission attempts. Try again later.' },
  keyGenerator: clientKey,
});

const adminLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: clientKey,
});

module.exports = { generalLimiter, submitLimiter, adminLimiter };
