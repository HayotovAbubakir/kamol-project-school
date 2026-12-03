import { hrLogin, hrReadableError, HrApiError } from './client.js'
import { hrConfigIds } from './config.js'
import { hrGetUploadPresignedId, hrUploadJpeg } from './files.js'
import {
  hrCreateEmployeeForStudent,
  hrDeleteEmployee,
  hrFindEmployeeId,
  hrListEmployeesPage,
  hrSearchEmployees,
  hrUpdateEmployeePhoto,
  kamolStudentDescription,
  studentIdFromHrDescription,
} from './employees.js'

const MAX_ATTEMPTS = 8
const RETRY_MS = 5 * 60 * 1000
const ORPHAN_DELETE_LIMIT = 8
const INGEST_STUDENT_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):/i

export function appliedStudentIdFromIngestResult(result) {
  return String(result || '').match(INGEST_STUDENT_RE)?.[1] || null
}

export function orphanHrEmployeeIds({ ingestRows, liveStudentIds, liveEmployeeIds }) {
  const orphans = new Set()
  for (const row of ingestRows || []) {
    const employeeId = row?.employee_id
    if (!employeeId || liveEmployeeIds.has(employeeId)) continue
    const studentId = appliedStudentIdFromIngestResult(row.result)
    if (studentId && !liveStudentIds.has(studentId)) orphans.add(employeeId)
  }
  return [...orphans]
}

export async function enqueueHrStudentJob(env, studentId, { reason = 'create' } = {}) {
  const status = reason === 'photo' ? 'pending' : 'pending_photo'
  const now = new Date().toISOString()
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO hr_student_jobs (student_id, status, attempts, next_attempt_at, last_error, updated_at)
      VALUES (?, ?, 0, ?, '', ?)
      ON CONFLICT(student_id) DO UPDATE SET
        status = excluded.status,
        attempts = 0,
        next_attempt_at = excluded.next_attempt_at,
        last_error = '',
        updated_at = excluded.updated_at`)
      .bind(studentId, status, Date.now(), now),
    env.DB.prepare(`UPDATE students SET hr_sync_status = ?, hr_sync_error = '' WHERE id = ?`)
      .bind(status, studentId),
  ])
}

/** Front rasm yo‘q + HR xodim bor = o‘chirish; rasm bor + xodim bor = yangilash. */
export function decideHrFaceAction({ hrEmployeeId, hasFrontPhoto }) {
  if (!hasFrontPhoto) return hrEmployeeId ? 'delete' : 'wait_photo'
  return hrEmployeeId ? 'update' : 'create'
}

export async function runHrStudentSyncJobs(env) {
  const now = Date.now()
  const { results } = await env.DB.prepare(`SELECT j.*, s.hr_employee_id, s.name, s.phone, s.login, s.hr_sync_status
    FROM hr_student_jobs j
    JOIN students s ON s.id = j.student_id
    WHERE j.status IN ('pending', 'processing', 'error')
      AND j.next_attempt_at <= ?
      AND j.attempts < ?
    ORDER BY j.next_attempt_at
    LIMIT 5`).bind(now, MAX_ATTEMPTS).all()

  let processed = 0
  for (const job of results || []) {
    processed += 1
    const processingAt = new Date().toISOString()
    await env.DB.batch([
      env.DB.prepare(`UPDATE hr_student_jobs SET status = 'processing', updated_at = ? WHERE student_id = ?`)
        .bind(processingAt, job.student_id),
      env.DB.prepare(`UPDATE students SET hr_sync_status = 'processing', hr_sync_error = '' WHERE id = ?`)
        .bind(job.student_id),
    ])
    try {
      await syncStudentHrFace(env, job)
    } catch (error) {
      if (error instanceof HrApiError && error.body) {
        console.error('HR sync failed', job.student_id, error.status, error.body.slice(0, 300))
      }
      const safe = hrReadableError(error).slice(0, 500)
      const dupPhone = /telefon raqami|phone number already exists/i.test(safe)
      const permanent = error instanceof HrApiError && (error.status === 403 || (error.status === 401 && !dupPhone))
      await deferJob(env, job.student_id, 'error', safe, { permanent })
      await env.DB.prepare(`UPDATE students SET hr_sync_status = ?, hr_sync_error = ? WHERE id = ?`)
        .bind('error', safe, job.student_id).run()
    }
  }
  return { processed }
}

export async function removeStudentFromHr(env, studentOrEmployeeId) {
  const student = typeof studentOrEmployeeId === 'string'
    ? { hr_employee_id: studentOrEmployeeId }
    : (studentOrEmployeeId || {})
  const ids = await collectStudentHrEmployeeIds(env, student)
  const session = await hrLogin(env)
  for (const term of [student.id && kamolStudentDescription(student.id), student.login, student.account_username].filter(Boolean)) {
    const found = await hrFindEmployeeId(env, session, term)
    if (found && !ids.includes(found)) ids.push(found)
  }
  if (!ids.length) return
  await rememberHrEmployeeDeletes(env, ids, student.id || student.name || '')
  for (const employeeId of ids) {
    await hrDeleteEmployee(env, session, employeeId)
    await forgetHrEmployeeDelete(env, employeeId)
  }
}

export async function runHrOrphanCleanup(env) {
  const last = await env.DB.prepare('SELECT value FROM hr_sync_state WHERE key = ?').bind('orphan_cleanup_at').first()
  const lastAt = Date.parse(last?.value || '')
  if (Number.isFinite(lastAt) && Date.now() - lastAt < 6 * 60 * 60 * 1000) {
    return { skipped: true }
  }
  const liveStudentIds = new Set(
    ((await env.DB.prepare('SELECT id FROM students').all()).results || []).map((row) => row.id),
  )
  const liveEmployeeIds = new Set(
    ((await env.DB.prepare('SELECT hr_employee_id FROM students WHERE hr_employee_id IS NOT NULL').all()).results || [])
      .map((row) => row.hr_employee_id)
      .filter(Boolean),
  )
  const ingestRows = (await env.DB.prepare(
    `SELECT DISTINCT employee_id, result FROM hr_attendance_ingest WHERE result LIKE '%:%'`,
  ).all()).results || []
  const tombstones = (await env.DB.prepare(
    `SELECT key FROM hr_sync_state WHERE key LIKE 'hr_delete:%'`,
  ).all()).results || []

  const ids = new Set(orphanHrEmployeeIds({ ingestRows, liveStudentIds, liveEmployeeIds }))
  for (const row of tombstones) {
    const employeeId = String(row.key || '').slice('hr_delete:'.length)
    if (employeeId && !liveEmployeeIds.has(employeeId)) ids.add(employeeId)
  }

  const session = await hrLogin(env)
  await collectTaggedOrphanEmployees(env, session, ids, liveStudentIds, liveEmployeeIds)

  let deleted = 0
  for (const employeeId of ids) {
    if (deleted >= ORPHAN_DELETE_LIMIT) break
    await hrDeleteEmployee(env, session, employeeId)
    await forgetHrEmployeeDelete(env, employeeId)
    deleted += 1
  }
  await env.DB.prepare(`INSERT INTO hr_sync_state (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
    .bind('orphan_cleanup_at', new Date().toISOString(), new Date().toISOString()).run()
  return { scanned: ids.size, deleted }
}

async function collectTaggedOrphanEmployees(env, session, ids, liveStudentIds, liveEmployeeIds) {
  const consider = (row) => {
    const employeeId = row?.employee_id
    if (!employeeId || liveEmployeeIds.has(employeeId) || row?.employee_is_admin) return
    const tagged = studentIdFromHrDescription(row.employee_description || row.description)
    if (tagged && !liveStudentIds.has(tagged)) ids.add(employeeId)
  }
  try {
    for (const row of await hrSearchEmployees(env, session, 'Kamol School student', { limit: 50 })) consider(row)
  } catch (error) {
    console.error('HR orphan search failed', error instanceof Error ? error.name : 'UnknownError')
  }
  try {
    let page = 1
    let totalPage = 1
    do {
      const listed = await hrListEmployeesPage(env, session, { page, limit: 50 })
      totalPage = listed.totalPage
      for (const row of listed.rows) consider(row)
      page += 1
    } while (page <= totalPage && page <= 6)
  } catch (error) {
    console.error('HR orphan list failed', error instanceof Error ? error.name : 'UnknownError')
  }
}

async function collectStudentHrEmployeeIds(env, student) {
  const ids = new Set()
  if (student.hr_employee_id) ids.add(student.hr_employee_id)
  if (student.id) {
    const extra = await env.DB.prepare(
      `SELECT DISTINCT employee_id FROM hr_attendance_ingest WHERE result LIKE ?`,
    ).bind(`${student.id}:%`).all()
    for (const row of extra.results || []) {
      if (row.employee_id) ids.add(row.employee_id)
    }
  }
  return [...ids]
}

async function rememberHrEmployeeDeletes(env, employeeIds, note) {
  const now = new Date().toISOString()
  const statements = employeeIds.filter(Boolean).map((employeeId) => env.DB.prepare(
    `INSERT INTO hr_sync_state (key, value, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).bind(`hr_delete:${employeeId}`, String(note || '').slice(0, 200), now))
  if (statements.length) await env.DB.batch(statements)
}

async function forgetHrEmployeeDelete(env, employeeId) {
  if (!employeeId) return
  await env.DB.prepare('DELETE FROM hr_sync_state WHERE key = ?').bind(`hr_delete:${employeeId}`).run()
}

async function syncStudentHrFace(env, job) {
  const photo = await env.DB.prepare(
    `SELECT r2_key FROM student_faces WHERE student_id = ? AND angle = 'front' ORDER BY created_at DESC LIMIT 1`,
  ).bind(job.student_id).first()
  const action = decideHrFaceAction({
    hrEmployeeId: job.hr_employee_id,
    hasFrontPhoto: Boolean(photo?.r2_key),
  })

  if (action === 'wait_photo') {
    await deferJob(env, job.student_id, 'pending_photo', 'front_rasm_yo‘q')
    await env.DB.prepare(`UPDATE students SET hr_sync_status = ?, hr_sync_error = ? WHERE id = ?`)
      .bind('pending_photo', '', job.student_id).run()
    return
  }

  if (action === 'delete') {
    const session = await hrLogin(env)
    await hrDeleteEmployee(env, session, job.hr_employee_id)
    await clearStudentHrLink(env, job.student_id)
    return
  }

  const ids = hrConfigIds(env)
  if (!ids.branchId || !ids.roleId || !ids.departmentId || !ids.workshiftId) {
    await deferJob(env, job.student_id, 'error', 'HR_DEFAULT_* to‘liq emas')
    await env.DB.prepare(`UPDATE students SET hr_sync_status = ?, hr_sync_error = ? WHERE id = ?`)
      .bind('error', 'HR UUID sozlanmagan', job.student_id).run()
    return
  }
  if (!env.FILES) throw new Error('R2 FILES binding yo‘q.')
  const object = await env.FILES.get(photo.r2_key)
  if (!object) throw new Error('R2 rasm topilmadi.')
  const bytes = await object.arrayBuffer()
  const session = await hrLogin(env)
  const presignedId = await hrGetUploadPresignedId(env, session)
  const contentType = object.httpMetadata?.contentType || 'image/jpeg'
  const ext = (photo.r2_key.split('.').pop() || 'jpg').replace(/[^a-z0-9]/gi, '') || 'jpg'
  const fileUuid = await hrUploadJpeg(env, presignedId, bytes, `${job.student_id}-front.${ext}`, contentType)
  if (!fileUuid) throw new Error('HR file UUID aniqlanmadi.')

  if (action === 'update') {
    await hrUpdateEmployeePhoto(env, session, job.hr_employee_id, fileUuid)
    await markStudentSynced(env, job.student_id, job.hr_employee_id)
    return
  }

  const account = await env.DB.prepare(
    `SELECT p.username FROM profiles p WHERE p.student_id = ? AND p.role = 'student' LIMIT 1`,
  ).bind(job.student_id).first()
  const employeeId = await hrCreateEmployeeForStudent(env, session, {
    student: { id: job.student_id, name: job.name, phone: job.phone },
    login: job.login || account?.username,
    fileUuid,
  })
  await markStudentSynced(env, job.student_id, employeeId)
}

async function deferJob(env, studentId, status, error, { permanent = false } = {}) {
  const job = await env.DB.prepare('SELECT attempts FROM hr_student_jobs WHERE student_id = ?').bind(studentId).first()
  const attempts = Number(job?.attempts || 0) + 1
  const delay = permanent ? MAX_ATTEMPTS * RETRY_MS : RETRY_MS
  await env.DB.prepare(`UPDATE hr_student_jobs SET status = ?, attempts = ?, next_attempt_at = ?, last_error = ?, updated_at = ?
    WHERE student_id = ?`)
    .bind(status, attempts, Date.now() + delay, error.slice(0, 500), new Date().toISOString(), studentId).run()
}

async function markStudentSynced(env, studentId, hrEmployeeId) {
  const now = new Date().toISOString()
  await env.DB.batch([
    env.DB.prepare(`UPDATE students SET hr_employee_id = ?, hr_sync_status = 'synced', hr_synced_at = ?, hr_sync_error = '' WHERE id = ?`)
      .bind(hrEmployeeId, now, studentId),
    env.DB.prepare(`UPDATE hr_student_jobs SET status = 'synced', last_error = '', updated_at = ? WHERE student_id = ?`)
      .bind(now, studentId),
  ])
}

async function clearStudentHrLink(env, studentId) {
  const now = new Date().toISOString()
  await env.DB.batch([
    env.DB.prepare(`UPDATE students SET hr_employee_id = NULL, hr_sync_status = 'pending_photo', hr_synced_at = NULL, hr_sync_error = '' WHERE id = ?`)
      .bind(studentId),
    env.DB.prepare(`UPDATE hr_student_jobs SET status = 'pending_photo', last_error = '', updated_at = ? WHERE student_id = ?`)
      .bind(now, studentId),
  ])
}
