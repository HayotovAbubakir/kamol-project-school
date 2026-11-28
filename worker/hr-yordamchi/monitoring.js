import { hrLogin, hrFetchAuth } from './client.js'
import { applyHrCheckIn, applyHrCheckOut } from './attendance-import.js'

const PAGE_LIMIT = 50
const OVERLAP_MS = 2 * 60 * 1000
const CURSOR_KEY = 'monitoring_poll_end'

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

/** HR monitoring → ingest + checkIn (faqat tasdiqlangan fieldlar). */
export async function runHrMonitoringPoll(env) {
  const session = await hrLogin(env)
  const now = new Date()
  const cursor = await getCursor(env)
  const start = cursor ? new Date(cursor.getTime() - OVERLAP_MS) : new Date(now.getTime() - 24 * 60 * 60 * 1000)
  const filter = {
    attendance_time_start: isoNoMs(start),
    attendance_time_end: isoNoMs(now),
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
  } while (page <= totalPage && page <= 20)

  const reprocessed = await reprocessStaleNoLessonRows(env)
  await setCursor(env, now.toISOString())
  return { ingested, applied, pages: Math.min(page - 1, totalPage), reprocessed }
}

/** Yangi davomat qoidalari chiqgach, avval `no_lesson` deb yopilgan ingest qatorlarini qayta urinadi. */
async function reprocessStaleNoLessonRows(env, limit = 30) {
  const { results } = await env.DB.prepare(`SELECT attendance_id FROM hr_attendance_ingest
    WHERE result = 'no_lesson' AND attendance_type = 'checkIn'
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