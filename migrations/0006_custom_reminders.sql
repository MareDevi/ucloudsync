-- Add custom Dida365 reminder configuration per user and track synced reminders per task
ALTER TABLE users ADD COLUMN ticktick_reminders TEXT;
ALTER TABLE synced_tasks ADD COLUMN reminders TEXT;
