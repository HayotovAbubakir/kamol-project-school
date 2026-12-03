import { z } from 'zod'
import { getEffectiveLesson } from '../shared/schedule.js'
import { addDays, eachDate, excusedDates, isHoliday, parseISODate } from '../shared/leave.js'

const DateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

function fail(message, status = 400) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

function scheduleIncludesTeacher(schedule, teacherId, groupTeacherId) {
  let slots = schedule
  if (typeof slots === 'string') {
    try { slots = JSON.parse(slots) } catch { slots = [] }
  }
  if (!Array.isArray(slots) || !slots.length) return groupTeacherId === teacherId
  return slots.some((slot) => (slot.teacherId || slot.teacher_id || groupTeacherId) === teacherId)
}

async function teacherOwns(env, profile, groupId, studentId) {
  if (!['owner', 'reception', 'teacher'].includes(profile?.role)) return false
  const member = await env.DB.prepare('SELECT 1 AS ok FROM group_students WHERE group_id = ? AND student_id = ? LIMIT 1')
    .bind(groupId, studentId).first()
  if (!member?.ok) return false
  if (profile.role !== 'teacher') return true
  const group = await env.DB.prepare('SELECT teacher_id, schedule FROM groups WHERE id = ?').bind(groupId).first()
  return scheduleIncludesTeacher(group?.schedule, profile.teacher_id, group?.teacher_id)
}

async function hasLesson(env, groupId, date) {
  const [group, versions, overrides, holidays] = await Promise.all([
    env.DB.prepare('SELECT id, teacher_id, schedule FROM groups WHERE id = ?').bind(groupId).first(),
    env.DB.prepare('SELECT * FROM schedule_versions WHERE group_id = ?').bind(groupId).all(),
    env.DB.prepare('SELECT * FROM schedule_overrides WHERE group_id = ? AND reverted_at IS NULL').bind(groupId).all(),
    env.DB.prepare('SELECT date, group_id FROM school_holidays WHERE date = ?').bind(date).all(),
  ])
  if (!group) return false
  if (isHoliday(date, groupId, holidays.results || [])) return false
  return getEffectiveLesson(groupId, date, {
    group,
    versions: versions.results || [],
    overrides: overrides.results || [],
  }).some((lesson) => !['cancelled', 'rescheduled'].includes(lesson.status))
}

export async function syncLeaveAttendance(env, leave) {
  const spanEnd = leave.end_date
  const [attendance, holidays] = await Promise.all([
    env.DB.prepare(`SELECT student_id, group_id, date, status, source, checked_in_at
      FROM attendance WHERE student_id = ? AND group_id = ? AND date >= ? AND date <= ?`)
      .bind(leave.student_id, leave.group_id, leave.start_date, spanEnd).all(),
    env.DB.prepare('SELECT date, group_id FROM school_holidays WHERE date >= ? AND date <= ?')
      .bind(leave.start_date, spanEnd).all(),
  ])
  const dates = new Set(excusedDates(leave, attendance.results || [], holidays.results || []))
  const now = new Date().toISOString()
  for (const date of eachDate(leave.start_date, spanEnd)) {
    if (!dates.has(date)) {
      await env.DB.prepare(`DELETE FROM attendance
        WHERE student_id = ? AND group_id = ? AND date = ? AND source = 'leave'`)
        .bind(leave.student_id, leave.group_id, date).run()
      continue
    }
    if (!(await hasLesson(env, leave.group_id, date))) {
      await env.DB.prepare(`DELETE FROM attendance
        WHERE student_id = ? AND group_id = ? AND date = ? AND source = 'leave'`)
        .bind(leave.student_id, leave.group_id, date).run()
      continue
    }
    const existing = await env.DB.prepare('SELECT id, source FROM attendance WHERE student_id = ? AND group_id = ? AND date = ?')
      .bind(leave.student_id, leave.group_id, date).first()
    if (existing && existing.source !== 'leave') continue
    const note = String(leave.reason || 'Sababli').slice(0, 240)
    if (!existing) {
      await env.DB.prepare(`INSERT INTO attendance
        (id, student_id, group_id, date, status, note, source, marked_by, marked_at)
        VALUES (?, ?, ?, ?, 'excused', ?, 'leave', ?, ?)`)
        .bind(crypto.randomUUID(), leave.student_id, leave.group_id, date, note, leave.created_by || null, now).run()
    } else {
      await env.DB.prepare(`UPDATE attendance SET status = 'excused', note = ?, marked_at = ? WHERE id = ?`)
        .bind(note, now, existing.id).run()
    }
  }
}

export async function reconcileLeavesForAttendance(env, { studentId, groupId, date, status }) {
  if (!studentId || !groupId || !date) return
  if (status && !['present', 'late', 'absent', 'excused'].includes(status)) return
  let results
  try {
    results = (await env.DB.prepare(`SELECT * FROM student_leaves
      WHERE student_id = ? AND group_id = ? AND start_date <= ? AND end_date >= ?`)
      .bind(studentId, groupId, date, date).all()).results || []
  } catch (error) {
    if (/no such table/i.test(error instanceof Error ? error.message : '')) return
    throw error
  }
  for (const leave of results || []) await syncLeaveAttendance(env, leave)
}

export async function handleLeaveRoutes(request, env, profile, pathname) {
  if (!profile) return fail('Ruxsat yo‘q.', 401)
  if (pathname === '/api/leaves' && request.method === 'POST') return saveLeave(request, env, profile)
  if (pathname === '/api/holidays' && request.method === 'POST') return saveHoliday(request, env, profile)
  return fail('Topilmadi.', 404)
}

async function saveLeave(request, env, profile) {
  let body
  try { body = await request.json() } catch { return fail('Ma’lumot noto‘g‘ri.') }
  const parsed = z.object({
    action: z.enum(['create', 'delete']),
    id: z.string().min(8).max(80).optional(),
    student_id: z.string().min(8).max(80).optional(),
    group_id: z.string().min(1).max(128).optional(),
    start_date: DateString.optional(),
    end_date: DateString.optional(),
    reason: z.string().trim().max(240).optional().default(''),
  }).strict().safeParse(body)
  if (!parsed.success) return fail('Sababli muddati noto‘g‘ri.')
  const data = parsed.data
  if (data.action === 'delete') {
    const leave = await env.DB.prepare('SELECT * FROM student_leaves WHERE id = ?').bind(data.id || '').first()
    if (!leave) return fail('Sababli topilmadi.', 404)
    if (!(await teacherOwns(env, profile, leave.group_id, leave.student_id))) return fail('Ruxsat yo‘q.', 403)
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM attendance WHERE student_id = ? AND group_id = ? AND date >= ? AND date <= ? AND source = 'leave'`)
        .bind(leave.student_id, leave.group_id, leave.start_date, leave.end_date),
      env.DB.prepare('DELETE FROM student_leaves WHERE id = ?').bind(leave.id),
    ])
    return json({ data: { id: leave.id, deleted: true } })
  }
  if (!data.student_id || !data.group_id || !data.start_date || !data.end_date) return fail('Sana va o‘quvchini tanlang.')
  if (!parseISODate(data.start_date) || !parseISODate(data.end_date) || data.end_date < data.start_date) {
    return fail('Sana oralig‘i noto‘g‘ri.')
  }
  if (eachDate(data.start_date, data.end_date).length > 180) return fail('Sababli muddati 180 kundan oshmasin.')
  if (!(await teacherOwns(env, profile, data.group_id, data.student_id))) return fail('Ruxsat yo‘q.', 403)
  const id = crypto.randomUUID()
  const leave = {
    id,
    student_id: data.student_id,
    group_id: data.group_id,
    start_date: data.start_date,
    end_date: data.end_date,
    reason: data.reason || 'Sababli',
    created_by: profile.id,
  }
  await env.DB.prepare(`INSERT INTO student_leaves
    (id, student_id, group_id, start_date, end_date, reason, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, leave.student_id, leave.group_id, leave.start_date, leave.end_date, leave.reason, profile.id).run()
  await syncLeaveAttendance(env, leave)
  return json({ data: leave }, 201)
}

async function saveHoliday(request, env, profile) {
  if (!['owner', 'reception'].includes(profile.role)) return fail('Ruxsat yo‘q.', 403)
  let body
  try { body = await request.json() } catch { return fail('Ma’lumot noto‘g‘ri.') }
  const parsed = z.object({
    action: z.enum(['create', 'delete']),
    id: z.string().min(8).max(80).optional(),
    date: DateString.optional(),
    group_id: z.string().max(128).optional().default(''),
    reason: z.string().trim().max(240).optional().default(''),
  }).strict().safeParse(body)
  if (!parsed.success) return fail('Dam kuni noto‘g‘ri.')
  const data = parsed.data
  if (data.action === 'delete') {
    const row = await env.DB.prepare('SELECT * FROM school_holidays WHERE id = ?').bind(data.id || '').first()
    if (!row) return fail('Dam kuni topilmadi.', 404)
    await env.DB.prepare('DELETE FROM school_holidays WHERE id = ?').bind(row.id).run()
    await clearLeaveOnHoliday(env, row.date, row.group_id)
    return json({ data: { id: row.id, deleted: true } })
  }
  if (!data.date || !parseISODate(data.date)) return fail('Sanani tanlang.')
  const groupId = data.group_id || ''
  if (groupId) {
    const group = await env.DB.prepare('SELECT id FROM groups WHERE id = ?').bind(groupId).first()
    if (!group) return fail('Guruh topilmadi.', 404)
  }
  const existing = await env.DB.prepare('SELECT id FROM school_holidays WHERE date = ? AND group_id = ?')
    .bind(data.date, groupId).first()
  if (existing?.id) return json({ data: { id: existing.id, date: data.date, group_id: groupId } })
  const id = crypto.randomUUID()
  await env.DB.prepare(`INSERT INTO school_holidays (id, date, group_id, reason, created_by)
    VALUES (?, ?, ?, ?, ?)`)
    .bind(id, data.date, groupId, data.reason || 'Dam', profile.id).run()
  await clearLeaveOnHoliday(env, data.date, groupId)
  return json({ data: { id, date: data.date, group_id: groupId, reason: data.reason || 'Dam' } }, 201)
}

async function clearLeaveOnHoliday(env, date, groupId) {
  const scope = groupId
    ? await env.DB.prepare(`SELECT * FROM student_leaves WHERE group_id = ? AND start_date <= ? AND end_date >= ?`)
      .bind(groupId, date, date).all()
    : await env.DB.prepare('SELECT * FROM student_leaves WHERE start_date <= ? AND end_date >= ?')
      .bind(date, date).all()
  for (const leave of scope.results || []) await syncLeaveAttendance(env, leave)
}

export { addDays }
