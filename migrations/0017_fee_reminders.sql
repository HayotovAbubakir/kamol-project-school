-- Oyiga bir marta: qarzdor o‘quvchiga Telegram eslatma (SMS yo‘q — bot xabari).
CREATE TABLE IF NOT EXISTS fee_reminders (
  student_id TEXT NOT NULL,
  year INTEGER NOT NULL,
  month INTEGER NOT NULL,
  remaining REAL NOT NULL DEFAULT 0,
  sent INTEGER NOT NULL DEFAULT 0,
  sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (student_id, year, month)
);

CREATE INDEX IF NOT EXISTS fee_reminders_month_idx ON fee_reminders(year, month, sent);
