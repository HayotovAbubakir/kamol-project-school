CREATE TABLE IF NOT EXISTS campus_visits (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  date TEXT NOT NULL,
  checked_in_at TEXT,
  checked_out_at TEXT,
  source TEXT NOT NULL DEFAULT 'hr',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (student_id, date)
);

CREATE INDEX IF NOT EXISTS campus_visits_student_date_idx ON campus_visits(student_id, date);
CREATE INDEX IF NOT EXISTS campus_visits_date_idx ON campus_visits(date);
