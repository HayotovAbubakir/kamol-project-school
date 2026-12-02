import { getEffectiveLesson, timeToMinutes } from '../shared/schedule.js'
import { isHoliday } from '../shared/leave.js'
import { tashkentClock } from '../shared/tashkent-clock.js'

export const EARLY_WINDOW_MINUTES = 60

/**
 * Dars bo‘yicha skan bosqichi va davomat holati.
 * Kelish: darsdan oldin/after = present; dars ichida kechiksa = late.
 */
export function lessonScanContext(scanMinutes, lesson) {
  const start = timeToMinutes(lesson?.startTime)
  const end = timeToMinutes(lesson?.endTime)
  if (start === null || end === null) {
    return { status: 'present', lateMinutes: 0, phase: 'unknown' }
  }
  if (scanMinutes < start - EARLY_WINDOW_MINUTES) {
    return { status: 'present', lateMinutes: 0, phase: 'very_early' }
  }
  if (scanMinutes <= start) {
    return { status: 'present', lateMinutes: 0, phase: 'before_lesson' }
  }
  if (scanMinutes <= end) {
    return { status: 'late', lateMinutes: Math.max(0, scanMinutes - start), phase: 'during' }
  }
  return { status: 'present', lateMinutes: 0, phase: 'after_lesson' }
}

/** Eski testlar va importlar uchun alias. */
export function faceAttendanceStatus(scanMinutes, lesson) {
  const { status, lateMinutes } = lessonScanContext(scanMinutes, lesson)
  return { status, lateMinutes }
}

function noteForCheckInPhase(phase) {
  if (phase === 'very_early') return 'Darsdan juda erta keldi'
  if (phase === 'after_lesson') return 'Dars tugagach keldi'
  return ''
}

function appendNote(existing, extra) {
  const parts = [...new Set([String(existing || '').trim(), String(extra || '').trim()].filter(Boolean))]
  return parts.join(' · ')
}

export function checkoutEffect(scanMinutes, lesson, row) {
  if (!row?.checked_in_at) {
    return { action: 'skip', code: 'checkout_without_checkin' }
  }
  const start = timeToMinutes(lesson?.startTime)
  const end = timeToMinutes(lesson?.endTime)
  if (start !== null && scanMinutes < start) {
    return { action: 'update', code: 'left_before_lesson', note: 'Darsdan oldin ketdi' }
  }
  if (end !== null && scanMinutes <= end) {
    return { action: 'update', code: 'left_during_lesson', note: 'Dars davomida chiqdi' }
  }
  return { action: 'update', code: 'left_after_lesson', note: '' }
}

export async function lessonsForStudentDay(env, studentId, date) {
  const { results: memberships } = await env.DB.prepare('SELECT group_id FROM group_students WHERE student_id = ?')
    .bind(studentId).all()
  const groupIds = [...new Set((memberships || []).map((row) => row.group_id).filter(Boolean))]
  return lessonsForGroups(env, groupIds, date)
}

async function lessonsForGroups(env, groupIds, date) {
  const ids = [...new Set(groupIds)].filter(Boolean).slice(0, 200)
  if (!ids.length) return { lessons: [], primaryGroupId: null }
  const placeholders = ids.map(() => '?').join(',')
  const [groups, versions, overrides] = await Promise.all([
    env.DB.prepare(`SELECT id, name, teacher_id, schedule FROM groups WHERE id IN (${placeholders})`).bind(...ids).all(),
    env.DB.prepare(`SELECT * FROM schedule_versions WHERE group_id IN (${placeholders})`).bind(...ids).all(),
    env.DB.prepare(`SELECT * FROM schedule_overrides WHERE group_id IN (${placeholders}) AND reverted_at IS NULL`).bind(...ids).all(),
  ])
  const state = { versions: versions.results || [], overrides: overrides.results || [] }
  let holidayRows = []
  try {
    holidayRows = (await env.DB.prepare('SELECT date, group_id FROM school_holidays WHERE date = ?').bind(date).all()).results || []
  } catch (error) {
    if (!/no such table/i.test(error instanceof Error ? error.message : '')) throw error
  }
  const lessons = []
  for (const group of groups.results || []) {
    if (isHoliday(date, group.id, holidayRows)) continue
    for (const lesson of getEffectiveLesson(group.id, date, { group, ...state })) {
      if (['cancelled', 'rescheduled'].includes(lesson.status)) continue
      lessons.push({ ...lesson, groupName: group.name })
    }
  }
  return { lessons, primaryGroupId: ids[0] || null }
}

async function upsertCheckInRow(env, { studentId, groupId, date, source, checkedIn, decision, phase }) {
  const existing = await env.DB.prepare('SELECT * FROM attendance WHERE student_id = ? AND group_id = ? AND date = ?')
    .bind(studentId, groupId, date).first()
  const lateMinutes = decision.status === 'late' ? decision.lateMinutes : 0
  const phaseNote = noteForCheckInPhase(phase)
  if (!existing) {
    await env.DB.prepare(`INSERT INTO attendance (id, student_id, group_id, date, status, note, source, checked_in_at, late_minutes, marked_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(crypto.randomUUID(), studentId, groupId, date, decision.status, phaseNote, source, checkedIn, lateMinutes, new Date().toISOString()).run()
    if (decision.status === 'present' || decision.status === 'late') {
      const { reconcileLeavesForAttendance } = await import('./leave.js')
      await reconcileLeavesForAttendance(env, { studentId, groupId, date, status: decision.status })
    }
    return `${groupId}:${decision.status}`
  }
  if (existing.source === 'manual' && existing.checked_in_at) {
    return `${groupId}:manual-override`
  }
  if (existing.checked_in_at && existing.checked_in_at <= checkedIn) {
    return `${groupId}:kept`
  }
    await env.DB.prepare(`UPDATE attendance SET status = ?, source = ?, checked_in_at = ?, late_minutes = ?,
    note = ?, marked_by = NULL, marked_at = ? WHERE id = ?`)
    .bind(decision.status, source, checkedIn, lateMinutes, appendNote(existing.note, phaseNote), new Date().toISOString(), existing.id).run()
  if (decision.status === 'present' || decision.status === 'late') {
    const { reconcileLeavesForAttendance } = await import('./leave.js')
    await reconcileLeavesForAttendance(env, { studentId, groupId, date, status: decision.status })
  }
  return `${groupId}:${decision.status}`
}

/** Face/HR kelish → attendance (manual yozuvga tegmaydi). */
export async function applyAutoCheckIn(env, studentId, scannedAt, source) {
  const clock = tashkentClock(scannedAt)
  const checkedIn = scannedAt.toISOString()
  const { lessons } = await lessonsForStudentDay(env, studentId, clock.date)
  const outcomes = []
  for (const lesson of lessons) {
    const decision = lessonScanContext(clock.minutes, lesson)
    outcomes.push(await upsertCheckInRow(env, {
      studentId,
      groupId: lesson.groupId,
      date: clock.date,
      source,
      checkedIn,
      decision,
      phase: decision.phase,
    }))
  }
  if (!outcomes.length) {
    return upsertCampusVisit(env, { studentId, date: clock.date, source, checkedIn })
  }
  return outcomes.join(',')
}

export async function upsertCampusVisit(env, { studentId, date, source, checkedIn = null, checkedOut = null }) {
  const existing = await env.DB.prepare('SELECT * FROM campus_visits WHERE student_id = ? AND date = ?')
    .bind(studentId, date).first()
  if (!existing) {
    await env.DB.prepare(`INSERT INTO campus_visits (id, student_id, date, checked_in_at, checked_out_at, source, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(crypto.randomUUID(), studentId, date, checkedIn, checkedOut, source, new Date().toISOString()).run()
    return checkedOut && !checkedIn ? 'campus_visit_out' : 'campus_visit'
  }
  const nextIn = existing.checked_in_at && checkedIn
    ? (existing.checked_in_at <= checkedIn ? existing.checked_in_at : checkedIn)
    : (existing.checked_in_at || checkedIn)
  const nextOut = existing.checked_out_at && checkedOut
    ? (existing.checked_out_at >= checkedOut ? existing.checked_out_at : checkedOut)
    : (existing.checked_out_at || checkedOut)
  await env.DB.prepare('UPDATE campus_visits SET checked_in_at = ?, checked_out_at = ?, source = ? WHERE id = ?')
    .bind(nextIn, nextOut, source || existing.source, existing.id).run()
  return checkedOut ? 'campus_visit_out' : 'campus_visit'
}

/** Shu guruhda berilgan kunda jadvalda dars bormi (bekor qilingan slotlarsiz). */
export async function groupHasLessonOnDate(env, groupId, date) {
  const { lessons } = await lessonsForGroups(env, [groupId], date)
  return lessons.length > 0
}

/** Dars kuni bo‘lmagan kunlarga xato tushgan face/hr «keldi» yozuvlarini olib tashlaydi. */
export async function pruneAttendanceWithoutScheduledLesson(env, limit = 50) {
  const { results } = await env.DB.prepare(`SELECT id, student_id, group_id, date, source, checked_in_at, checked_out_at FROM attendance
    WHERE source IN ('face', 'hr') AND status IN ('present', 'late')
    ORDER BY date DESC, marked_at DESC LIMIT ?`).bind(limit).all()
  let removed = 0
  for (const row of results || []) {
    const hasLesson = await groupHasLessonOnDate(env, row.group_id, row.date)
    if (!hasLesson) {
      await upsertCampusVisit(env, {
        studentId: row.student_id,
        date: row.date,
        source: row.source,
        checkedIn: row.checked_in_at,
        checkedOut: row.checked_out_at,
      })
      await env.DB.prepare('DELETE FROM attendance WHERE id = ? AND source IN (\'face\', \'hr\')').bind(row.id).run()
      removed += 1
    }
  }
  return removed
}

/** HR ketish — faqat avval kelgan yozuvni yangilaydi; kelmasdan ketish «kelmadi»ga aylanmaydi. */
export async function applyAutoCheckOut(env, studentId, scannedAt, source = 'hr') {
  const clock = tashkentClock(scannedAt)
  const checkedOut = scannedAt.toISOString()
  const { lessons } = await lessonsForStudentDay(env, studentId, clock.date)
  if (!lessons.length) {
    return upsertCampusVisit(env, { studentId, date: clock.date, source, checkedOut })
  }
  const targets = lessons
  const outcomes = []
  for (const lesson of targets) {
    const existing = await env.DB.prepare('SELECT * FROM attendance WHERE student_id = ? AND group_id = ? AND date = ?')
      .bind(studentId, lesson.groupId, clock.date).first()
    const effect = checkoutEffect(clock.minutes, lesson, existing)
    if (effect.action === 'skip') {
      outcomes.push(`${lesson.groupId}:${effect.code}`)
      continue
    }
    if (existing?.source === 'manual') {
      outcomes.push(`${lesson.groupId}:manual-override`)
      continue
    }
    const note = appendNote(existing?.note, effect.note)
    await env.DB.prepare(`UPDATE attendance SET checked_out_at = ?, note = ?, source = ?, marked_at = ? WHERE id = ?`)
      .bind(checkedOut, note, source, new Date().toISOString(), existing.id).run()
    outcomes.push(`${lesson.groupId}:${effect.code}`)
  }
  return outcomes.length ? outcomes.join(',') : 'no_group'
}