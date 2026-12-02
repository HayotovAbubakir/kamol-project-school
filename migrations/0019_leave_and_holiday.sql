-- Sababli muddat va dam kuni. Davomatga `excused` holati va `leave` manbasi.

CREATE TABLE IF NOT EXISTS student_leaves (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS student_leaves_range_idx ON student_leaves(student_id, group_id, start_date, end_date);

CREATE TABLE IF NOT EXISTS school_holidays (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  group_id TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (date, group_id)
);

PRAGMA foreign_keys = OFF;

DROP TRIGGER IF EXISTS attendance_bot_event_insert;
DROP TRIGGER IF EXISTS attendance_bot_event_update;

CREATE TABLE attendance_leave_migrate (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  date TEXT NOT NULL DEFAULT (date('now')),
  status TEXT NOT NULL CHECK (status IN ('present', 'late', 'absent', 'excused')),
  note TEXT NOT NULL DEFAULT '',
  marked_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  marked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'face', 'hr', 'leave')),
  checked_in_at TEXT,
  checked_out_at TEXT,
  late_minutes INTEGER,
  UNIQUE (student_id, group_id, date)
);

INSERT INTO attendance_leave_migrate
  SELECT id, student_id, group_id, date, status, note, marked_by, marked_at, source, checked_in_at, checked_out_at, late_minutes
  FROM attendance;

DROP TABLE attendance;
ALTER TABLE attendance_leave_migrate RENAME TO attendance;

CREATE INDEX IF NOT EXISTS attendance_date_idx ON attendance(date);
CREATE INDEX IF NOT EXISTS attendance_group_date_idx ON attendance(group_id, date);
CREATE INDEX IF NOT EXISTS attendance_student_date_idx ON attendance(student_id, date);

CREATE TRIGGER attendance_bot_event_insert
AFTER INSERT ON attendance
BEGIN
  INSERT INTO bot_events (table_name, row_data)
  VALUES ('attendance', json_object(
    'id', NEW.id,
    'student_id', NEW.student_id,
    'group_id', NEW.group_id,
    'date', NEW.date,
    'status', NEW.status,
    'source', NEW.source
  ));
END;

CREATE TRIGGER attendance_bot_event_update
AFTER UPDATE ON attendance
BEGIN
  INSERT INTO bot_events (table_name, row_data)
  VALUES ('attendance', json_object(
    'id', NEW.id,
    'student_id', NEW.student_id,
    'group_id', NEW.group_id,
    'date', NEW.date,
    'status', NEW.status,
    'source', NEW.source
  ));
END;

PRAGMA foreign_keys = ON;
