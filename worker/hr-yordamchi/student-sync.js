import { hrLogin, hrReadableError, HrApiError } from './client.js'
import { hrConfigIds } from './config.js'
import { hrGetUploadPresignedId, hrUploadJpeg } from './files.js'
import { hrCreateEmployeeForStudent, hrDeleteEmployee, hrUpdateEmployeePhoto } from './employees.js'

const MAX_ATTEMPTS = 8
const RETRY_MS = 5 * 60 * 1000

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
    WHERE j.status IN ('pending', 'pending_photo', 'processing', 'error')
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

export async function removeStudentFromHr(env, hrEmployeeId) {
  if (!hrEmployeeId) return
  const session = await hrLogin(env)
  await hrDeleteEmployee(env, session, hrEmployeeId)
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
