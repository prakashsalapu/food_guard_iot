-- Unknown legacy activity stays unknown; migration time is not a login time.
ALTER TABLE sessions ADD COLUMN user_agent varchar(512),
  ADD COLUMN created_at timestamptz(6),
  ADD COLUMN last_seen_at timestamptz(6);
ALTER TABLE sessions ALTER COLUMN created_at SET DEFAULT CURRENT_TIMESTAMP;
