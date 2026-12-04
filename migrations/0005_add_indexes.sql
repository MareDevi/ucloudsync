-- Index user_id lookup for per-user sync queries
CREATE INDEX IF NOT EXISTS idx_synced_tasks_user_id ON synced_tasks(user_id);
CREATE INDEX IF NOT EXISTS idx_synced_tasks_user_source_status ON synced_tasks(user_id, source, source_status);
