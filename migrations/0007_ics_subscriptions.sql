-- Add private ICS subscription settings to users and a neutral assignments cache table.
-- The assignments table lets UCloud/Ketangpai items be served over ICS even when
-- Dida365 is not bound, independent of the synced_tasks mapping.
ALTER TABLE users ADD COLUMN ics_token TEXT;
ALTER TABLE users ADD COLUMN ics_enabled INTEGER DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_ics_token ON users(ics_token) WHERE ics_token IS NOT NULL;

CREATE TABLE IF NOT EXISTS assignments (
    source TEXT NOT NULL, -- 'ucloud' or 'ketangpai'
    activity_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT,
    due_date TEXT,
    source_status INTEGER DEFAULT 0, -- 0: undone, non-zero: completed
    updated_at INTEGER DEFAULT (strftime('%s', 'now')),
    PRIMARY KEY (source, activity_id, user_id),
    FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_assignments_user_status ON assignments(user_id, source_status);
