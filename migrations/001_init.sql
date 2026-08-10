-- BLACK submissions schema
-- Run once against the target database (see scripts/migrate.js or README).

CREATE TABLE IF NOT EXISTS submissions (
    id              BIGSERIAL PRIMARY KEY,
    wallet_address  VARCHAR(42) NOT NULL,
    followed_x      BOOLEAN NOT NULL DEFAULT FALSE,
    submitted_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT submissions_wallet_address_format CHECK (wallet_address ~ '^0x[0-9a-f]{40}$'),
    CONSTRAINT submissions_wallet_address_unique UNIQUE (wallet_address)
);

CREATE INDEX IF NOT EXISTS idx_submissions_submitted_at ON submissions (submitted_at DESC);
