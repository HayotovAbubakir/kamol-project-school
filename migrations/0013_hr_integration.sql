-- HR Yordamchi integratsiyasi (employee mapping, davomat ingest, sinxron holati).
-- Faqat schema; Worker HR_SYNC_ENABLED=true bo'lganda ishlaydi.

ALTER TABLE students ADD COLUMN hr_employee_id TEXT;
ALTER TABLE students ADD COLUMN hr_sync_status TEXT NOT NULL DEFAULT 'idle';
ALTER TABLE students ADD COLUMN hr_synced_at TEXT;
ALTER TABLE students ADD COLUMN hr_sync_error TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS students_hr_employee_id_uq
  ON students(hr_employee_id) WHERE hr_employee_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS hr_sync_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS hr_student_jobs (
  student_id TEXT PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'pending_photo', 'processing', 'synced', 'error')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS hr_attendance_ingest (
  attendance_id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
  attendance_time TEXT NOT NULL,
  attendance_type TEXT NOT NULL,
  raw_json TEXT NOT NULL DEFAULT '{}',
  processed_at TEXT,
  result TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS hr_attendance_ingest_employee_idx ON hr_attendance_ingest(employee_id);
CREATE INDEX IF NOT EXISTS hr_attendance_ingest_unprocessed_idx ON hr_attendance_ingest(processed_at, attendance_time);

-- attendance.source: 'hr' qo'shish (SQLite CHECK o'zgartirish).
PRAGMA foreign_keys = OFF;

DROP TRIGGER IF EXISTS attendance_bot_event_insert;
DROP TRIGGER IF EXISTS attendance_bot_event_update;

CREATE TABLE attendance_hr_migrate (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  date TEXT NOT NULL DEFAULT (date('now')),
  status TEXT NOT NULL CHECK (status IN ('present', 'late', 'absent')),
  note TEXT NOT NULL DEFAULT '',
  marked_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  marked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'face', 'hr')),
  checked_in_at TEXT,
  late_minutes INTEGER,
  UNIQUE (student_id, group_id, date)
);

INSERT INTO attendance_hr_migrate
  SELECT id, student_id, group_id, date, status, note, marked_by, marked_at, source, checked_in_at, late_minutes
  FROM attendance;

DROP TABLE attendance;
ALTER TABLE attendance_hr_migrate RENAME TO attendance;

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