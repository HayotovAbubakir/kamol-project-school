CREATE TABLE IF NOT EXISTS bot_login_pending (
  chat_id INTEGER PRIMARY KEY,
  step TEXT NOT NULL,
  username TEXT NOT NULL DEFAULT '',
  expires_at INTEGER NOT NULL
);
