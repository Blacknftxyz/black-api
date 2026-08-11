-- Admin-configurable claim-flow tasks.
-- The frontend fetches active tasks from GET /api/tasks instead of hardcoding steps.

CREATE TABLE IF NOT EXISTS tasks (
    id              BIGSERIAL PRIMARY KEY,
    type            VARCHAR(32) NOT NULL,
    title           VARCHAR(200) NOT NULL,
    description     TEXT,
    url             TEXT,
    config          JSONB NOT NULL DEFAULT '{}'::jsonb,
    required        BOOLEAN NOT NULL DEFAULT TRUE,
    active          BOOLEAN NOT NULL DEFAULT FALSE,
    position        INTEGER NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT tasks_type_check CHECK (
        type IN ('follow_x', 'like_x', 'comment_x', 'repost_x', 'visit_url', 'wallet_submission')
    )
);

CREATE INDEX IF NOT EXISTS idx_tasks_position ON tasks (position ASC);
CREATE INDEX IF NOT EXISTS idx_tasks_active ON tasks (active);

-- At most one wallet_submission task can ever exist — it's the structural final step.
CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_unique_wallet_submission
    ON tasks (type) WHERE type = 'wallet_submission';

-- Seed: migrate the current live flow into the task system, copy-for-copy identical.
INSERT INTO tasks (type, title, description, url, config, required, active, position)
VALUES
    (
        'follow_x',
        'Prove your intent.',
        NULL,
        'https://x.com/BlackRH__',
        '{"cta": "FOLLOW BLACK ON X", "continueCta": "I''VE FOLLOWED — CONTINUE"}'::jsonb,
        TRUE,
        TRUE,
        0
    ),
    (
        'wallet_submission',
        'Claim your place.',
        NULL,
        NULL,
        '{}'::jsonb,
        TRUE,
        TRUE,
        1
    );
