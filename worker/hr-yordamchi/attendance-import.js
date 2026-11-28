import { faceAttendanceStatus, tashkentClock } from '../face-id.js'
import { getEffectiveLesson } from '../../shared/schedule.js'

async function lessonsForGroups(env, groupIds, date) {
  const ids = [...new Set(groupIds)].filter(Boolean).slice(0, 200)
  if (!ids.length) return []
  const placeholders = ids.map(() => '?').join(',')
  const [groups, versions, overrides] = await Promise.all([
    env.DB.prepare(`SELECT id, name, teacher_id, schedule FROM groups WHERE id IN (${placeholders})`).bind(...ids).all(),
    env.DB.prepare(`SELECT * FROM schedule_versions WHERE group_id IN (${placeholders})`).bind(...ids).all(),
    env.DB.prepare(`SELECT * FROM schedule_overrides WHERE group_id IN (${placeholders}) AND reverted_at IS NULL`).bind(...ids).all(),
  ])
  const state = { versions: versions.results || [], overrides: overrides.results || [] }
  const lessons = []
  for (const group of groups.results || []) {
    for (const lesson of getEffectiveLesson(group.id, date, { group, ...state })) {
      if (['cancelled', 'rescheduled'].includes(lesson.status)) continue
      lessons.push({ ...lesson, groupName: group.name })
    }
  }
  return lessons
}

/** HR checkIn → attendance (manual yozuvga tegmaydi). */
export async function applyHrCheckIn(env, studentId, scannedAt) {
  const clock = tashkentClock(scannedAt)
  const { results: memberships } = await env.DB.prepare('SELECT group_id FROM group_students WHERE student_id = ?')
    .bind(studentId).all()
  const lessons = await lessonsForGroups(env, (memberships || []).map((row) => row.group_id), clock.date)
  const checkedIn = scannedAt.toISOString()
  const outcomes = []
  for (const lesson of lessons) {
    const decision = faceAttendanceStatus(clock.minutes, lesson)
    const existing = await env.DB.prepare('SELECT * FROM attendance WHERE student_id = ? AND group_id = ? AND date = ?')
      .bind(studentId, lesson.groupId, clock.date).first()
    const lateMinutes = decision.status === 'late' ? decision.lateMinutes : 0
    if (!existing) {
      await env.DB.prepare(`INSERT INTO attendance (id, student_id, group_id, date, status, note, source, checked_in_at, late_minutes, marked_at)
        VALUES (?, ?, ?, ?, ?, '', 'hr', ?, ?, ?)`)
        .bind(crypto.randomUUID(), studentId, lesson.groupId, clock.date, decision.status, checkedIn, lateMinutes, new Date().toISOString()).run()
      outcomes.push(`${lesson.groupId}:${decision.status}`)
      continue
    }
    if (existing.source === 'manual' && existing.checked_in_at) {
      outcomes.push(`${lesson.groupId}:manual-override`)
      continue
    }
    if (existing.checked_in_at && existing.checked_in_at <= checkedIn) {
      outcomes.push(`${lesson.groupId}:kept`)
      continue
    }
    await env.DB.prepare(`UPDATE attendance SET status = ?, source = 'hr', checked_in_at = ?, late_minutes = ?,
      marked_by = NULL, marked_at = ? WHERE id = ?`)
      .bind(decision.status, checkedIn, lateMinutes, new Date().toISOString(), existing.id).run()
    outcomes.push(`${lesson.groupId}:${decision.status}`)
  }
  // Jadvalda shu kunda dars bo‘lmasa ham (shanba/yakshanba va h.k.) Face/HR kelishi «Keldi» sifatida saqlanadi.
  if (!outcomes.length) {
    const groupIds = [...new Set((memberships || []).map((row) => row.group_id).filter(Boolean))]
    const groupId = groupIds[0]
    if (groupId) {
      const existing = await env.DB.prepare('SELECT * FROM attendance WHERE student_id = ? AND group_id = ? AND date = ?')
        .bind(studentId, groupId, clock.date).first()
      if (!existing) {
        await env.DB.prepare(`INSERT INTO attendance (id, student_id, group_id, date, status, note, source, checked_in_at, late_minutes, marked_at)
          VALUES (?, ?, ?, ?, 'present', '', 'hr', ?, 0, ?)`)
          .bind(crypto.randomUUID(), studentId, groupId, clock.date, checkedIn, new Date().toISOString()).run()
        outcomes.push(`${groupId}:present`)
      } else if (existing.source === 'manual' && existing.checked_in_at) {
        outcomes.push(`${groupId}:manual-override`)
      } else if (!existing.checked_in_at || existing.checked_in_at > checkedIn) {
        await env.DB.prepare(`UPDATE attendance SET status = 'present', source = 'hr', checked_in_at = ?, late_minutes = 0,
          marked_by = NULL, marked_at = ? WHERE id = ?`)
          .bind(checkedIn, new Date().toISOString(), existing.id).run()
        outcomes.push(`${groupId}:present`)
      } else {
        outcomes.push(`${groupId}:kept`)
      }
    }
  }
  return outcomes.length ? outcomes.join(',') : 'no_group'
}