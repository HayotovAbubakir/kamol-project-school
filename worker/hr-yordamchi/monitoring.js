import { hrLogin, hrFetchAuth } from './client.js'
import { applyHrCheckIn, applyHrCheckOut } from './attendance-import.js'
import { lessonsForStudentDay, pruneAttendanceWithoutScheduledLesson } from '../attendance-auto.js'
import { tashkentClock } from '../../shared/tashkent-clock.js'

const PAGE_LIMIT = 50
const OVERLAP_MS = 2 * 60 * 1000
const CURSOR_KEY = 'monitoring_poll_end'
const DEEP_SYNC_DAY_KEY = 'monitoring_deep_sync_day'
const DEEP_SYNC_DAYS = 45
const INITIAL_POLL_MS = 7 * 24 * 60 * 60 * 1000

async function getCursor(env) {
  const row = await env.DB.prepare('SELECT value FROM hr_sync_state WHERE key = ?').bind(CURSOR_KEY).first()
  if (!row?.value) return null
  const date = new Date(row.value)
  return Number.isNaN(date.getTime()) ? null : date
}

async function setCursor(env, iso) {
  await env.DB.prepare(`INSERT INTO hr_sync_state (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
    .bind(CURSOR_KEY, iso, new Date().toISOString()).run()
}

function isoNoMs(date) {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z').replace('Z', '').slice(0, 19)
}

function tashkentToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

async function syncStateValue(env, key) {
  const row = await env.DB.prepare('SELECT value FROM hr_sync_state WHERE key = ?').bind(key).first()
  return row?.value || ''
}

async function setSyncStateValue(env, key, value) {
  await env.DB.prepare(`INSERT INTO hr_sync_state (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
    .bind(key, value, new Date().toISOString()).run()
}

async function ingestMonitoringWindow(env, session, start, end) {
  const filter = {
    attendance_time_start: isoNoMs(start),
    attendance_time_end: isoNoMs(end),
  }
  let page = 1
  let totalPage = 1
  let ingested = 0
  let applied = 0
  do {
    const body = JSON.stringify(filter)
    const result = await hrFetchAuth(env, `/api/monitoring/filter?page=${page}&limit=${PAGE_LIMIT}`, {
      method: 'POST',
      body,
    }, session)
    totalPage = Number(result?.total_page) || 1
    const rows = Array.isArray(result?.data) ? result.data : []
    for (const row of rows) {
      const attendanceId = row?.attendance_id
      if (!attendanceId) continue
      const insert = await env.DB.prepare(`INSERT OR IGNORE INTO hr_attendance_ingest
        (attendance_id, employee_id, attendance_time, attendance_type, raw_json)
        VALUES (?, ?, ?, ?, ?)`)
        .bind(
          attendanceId,
          row?.employee?.employee_id || '',
          row?.attendance_time || '',
          row?.attendance_type || '',
          JSON.stringify(row).slice(0, 8000),
        ).run()
      if (insert.meta?.changes) ingested += 1
      const appliedOne = await processIngestRow(env, attendanceId)
      if (appliedOne) applied += 1
    }
    page += 1
  } while (page <= totalPage && page <= 30)
  return { ingested, applied, pages: Math.min(page - 1, totalPage) }
}

/** HR monitoring → ingest + checkIn (faqat tasdiqlangan fieldlar). */
export async function runHrMonitoringPoll(env) {
  const session = await hrLogin(env)
  const now = new Date()
  const cursor = await getCursor(env)
  const start = cursor ? new Date(cursor.getTime() - OVERLAP_MS) : new Date(now.getTime() - INITIAL_POLL_MS)
  const poll = await ingestMonitoringWindow(env, session, start, now)

  let deep = null
  const today = tashkentToday()
  if (await syncStateValue(env, DEEP_SYNC_DAY_KEY) !== today) {
    const deepStart = new Date(now.getTime() - DEEP_SYNC_DAYS * 24 * 60 * 60 * 1000)
    deep = await ingestMonitoringWindow(env, session, deepStart, now)
    await setSyncStateValue(env, DEEP_SYNC_DAY_KEY, today)
  }

  const reprocessed = await reprocessStaleNoLessonRows(env)
  const backfilled = await backfillMissingLessonAttendanceFromIngest(env)
  const pruned = await pruneAttendanceWithoutScheduledLesson(env, 80)
  await setCursor(env, now.toISOString())
  return { ...poll, deep, reprocessed, backfilled, pruned }
}

/** Ingest qayta ishlangan, lekin dars kuniga attendance yozilmagan checkInlarni qayta urinadi. */
async function backfillMissingLessonAttendanceFromIngest(env, limit = 60) {
  const { results } = await env.DB.prepare(`SELECT attendance_id, employee_id, attendance_time FROM hr_attendance_ingest
    WHERE attendance_type = 'checkIn' AND processed_at IS NOT NULL
    ORDER BY attendance_time DESC LIMIT ?`).bind(limit).all()
  let applied = 0
  for (const row of results || []) {
    const student = await env.DB.prepare('SELECT id FROM students WHERE hr_employee_id = ?').bind(row.employee_id).first()
    if (!student?.id) continue
    const scannedAt = new Date(row.attendance_time)
    if (Number.isNaN(scannedAt.getTime())) continue
    const { date } = tashkentClock(scannedAt)
    const { lessons } = await lessonsForStudentDay(env, student.id, date)
    if (!lessons.length) continue
    const existing = await env.DB.prepare('SELECT id FROM attendance WHERE student_id = ? AND date = ? LIMIT 1')
      .bind(student.id, date).first()
    if (existing?.id) continue
    await env.DB.prepare(`UPDATE hr_attendance_ingest SET processed_at = NULL, result = '' WHERE attendance_id = ?`)
      .bind(row.attendance_id).run()
    if (await processIngestRow(env, row.attendance_id)) applied += 1
  }
  return applied
}

/** Yangi davomat qoidalari chiqgach, avval `no_lesson` deb yopilgan ingest qatorlarini qayta urinadi. */
async function reprocessStaleNoLessonRows(env, limit = 30) {
  const { results } = await env.DB.prepare(`SELECT attendance_id FROM hr_attendance_ingest
    WHERE attendance_type = 'checkIn'
      AND result IN ('no_lesson', 'no_lesson_day', 'no_group', 'unknown_employee')
    ORDER BY attendance_time DESC LIMIT ?`).bind(limit).all()
  let applied = 0
  for (const row of results || []) {
    await env.DB.prepare(`UPDATE hr_attendance_ingest SET processed_at = NULL, result = '' WHERE attendance_id = ?`)
      .bind(row.attendance_id).run()
    if (await processIngestRow(env, row.attendance_id)) applied += 1
  }
  return applied
}

async function processIngestRow(env, attendanceId) {
  const row = await env.DB.prepare('SELECT * FROM hr_attendance_ingest WHERE attendance_id = ? AND processed_at IS NULL')
    .bind(attendanceId).first()
  if (!row) return false
  if (row.attendance_type !== 'checkIn' && row.attendance_type !== 'checkOut') {
    await env.DB.prepare(`UPDATE hr_attendance_ingest SET processed_at = ?, result = ? WHERE attendance_id = ?`)
      .bind(new Date().toISOString(), 'skipped_type', attendanceId).run()
    return false
  }
  if (!row.employee_id) {
    await env.DB.prepare(`UPDATE hr_attendance_ingest SET processed_at = ?, result = ? WHERE attendance_id = ?`)
      .bind(new Date().toISOString(), 'no_employee_id', attendanceId).run()
    return false
  }
  const student = await env.DB.prepare('SELECT id FROM students WHERE hr_employee_id = ?').bind(row.employee_id).first()
  if (!student?.id) {
    await env.DB.prepare(`UPDATE hr_attendance_ingest SET processed_at = ?, result = ? WHERE attendance_id = ?`)
      .bind(new Date().toISOString(), 'unknown_employee', attendanceId).run()
    return false
  }
  const scannedAt = new Date(row.attendance_time)
  if (Number.isNaN(scannedAt.getTime())) {
    await env.DB.prepare(`UPDATE hr_attendance_ingest SET processed_at = ?, result = ? WHERE attendance_id = ?`)
      .bind(new Date().toISOString(), 'bad_time', attendanceId).run()
    return false
  }
  try {
    const outcome = row.attendance_type === 'checkOut'
      ? await applyHrCheckOut(env, student.id, scannedAt)
      : await applyHrCheckIn(env, student.id, scannedAt)
    await env.DB.prepare(`UPDATE hr_attendance_ingest SET processed_at = ?, result = ? WHERE attendance_id = ?`)
      .bind(new Date().toISOString(), outcome, attendanceId).run()
    return true
  } catch (error) {
    const message = error instanceof Error ? error.message : 'apply_failed'
    await env.DB.prepare(`UPDATE hr_attendance_ingest SET processed_at = ?, result = ? WHERE attendance_id = ?`)
      .bind(new Date().toISOString(), message.slice(0, 500), attendanceId).run()
    return false
  }
}