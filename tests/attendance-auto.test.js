import { describe, expect, it } from 'vitest'
import {
  applyAutoCheckIn,
  applyAutoCheckOut,
  checkoutEffect,
  faceAttendanceStatus,
  lessonScanContext,
  EARLY_WINDOW_MINUTES,
} from '../worker/attendance-auto.js'

const lesson = { startTime: '14:00', endTime: '15:30' }

describe('automatic attendance scan rules', () => {
  it('marks early arrival and after-lesson visits as present', () => {
    expect(lessonScanContext(8 * 60, lesson)).toMatchObject({ status: 'present', phase: 'very_early' })
    expect(lessonScanContext(13 * 60, lesson)).toMatchObject({ status: 'present', phase: 'before_lesson' })
    expect(faceAttendanceStatus(14 * 60, lesson)).toEqual({ status: 'present', lateMinutes: 0 })
    expect(faceAttendanceStatus(14 * 60 + 12, lesson)).toEqual({ status: 'late', lateMinutes: 12 })
    expect(lessonScanContext(16 * 60, lesson)).toMatchObject({ status: 'present', phase: 'after_lesson' })
    expect(EARLY_WINDOW_MINUTES).toBeGreaterThan(0)
  })

  it('skips checkout when there was no check-in', () => {
    expect(checkoutEffect(12 * 60, lesson, null)).toEqual({ action: 'skip', code: 'checkout_without_checkin' })
    expect(checkoutEffect(15 * 60, lesson, { checked_in_at: null })).toEqual({ action: 'skip', code: 'checkout_without_checkin' })
  })

  it('records early leave notes when checkout happens around the lesson window', () => {
    const row = { checked_in_at: '2026-11-27T08:00:00.000Z', note: '' }
    expect(checkoutEffect(13 * 60, lesson, row)).toEqual({ action: 'update', code: 'left_before_lesson', note: 'Darsdan oldin ketdi' })
    expect(checkoutEffect(14 * 60 + 30, lesson, row)).toEqual({ action: 'update', code: 'left_during_lesson', note: 'Dars davomida chiqdi' })
    expect(checkoutEffect(16 * 60, lesson, row)).toEqual({ action: 'update', code: 'left_after_lesson', note: '' })
  })
})

describe('automatic attendance persistence', () => {
  const studentId = 'student-att-auto'
  const groupId = 'group-att-auto'
  const lessonDate = '2026-11-27'
  const schedule = JSON.stringify([{ day: 5, startTime: '14:00', endTime: '15:30' }])

  function createEnv() {
    const attendance = []
    const visits = []
    const prepare = (sql) => ({
      bind: (...args) => ({
        first: async () => {
          if (sql.includes('FROM group_students')) return { group_id: groupId }
          if (sql.includes('FROM campus_visits WHERE')) {
            return visits.find((row) => row.student_id === args[0] && row.date === args[1]) || null
          }
          if (sql.includes('FROM attendance WHERE')) {
            return attendance.find((row) => row.student_id === args[0] && row.group_id === args[1] && row.date === args[2]) || null
          }
          if (sql.includes('FROM groups WHERE')) return { id: groupId, name: 'G1', schedule }
          return null
        },
        all: async () => {
          if (sql.includes('group_students')) return { results: [{ group_id: groupId }] }
          if (sql.includes('schedule_versions')) return { results: [] }
          if (sql.includes('schedule_overrides')) return { results: [] }
          if (sql.includes('FROM groups WHERE')) return { results: [{ id: groupId, name: 'G1', schedule }] }
          return { results: [] }
        },
        run: async () => {
          if (sql.startsWith('INSERT INTO attendance')) {
            attendance.push({
              id: args[0],
              student_id: args[1],
              group_id: args[2],
              date: args[3],
              status: args[4],
              note: args[5],
              source: args[6],
              checked_in_at: args[7],
              late_minutes: args[8],
              checked_out_at: null,
            })
          }
          if (sql.startsWith('UPDATE attendance SET checked_out_at')) {
            const row = attendance.find((item) => item.id === args[4])
            if (row) {
              row.checked_out_at = args[0]
              row.note = args[1]
            }
          }
          if (sql.startsWith('INSERT INTO campus_visits')) {
            visits.push({
              id: args[0],
              student_id: args[1],
              date: args[2],
              checked_in_at: args[3],
              checked_out_at: args[4],
              source: args[5],
            })
          }
          if (sql.startsWith('UPDATE campus_visits SET')) {
            const row = visits.find((item) => item.id === args[3])
            if (row) {
              row.checked_in_at = args[0]
              row.checked_out_at = args[1]
              row.source = args[2]
            }
          }
          return { meta: { changes: 1 } }
        },
      }),
    })
    return { DB: { prepare } }
  }

  it('records a campus visit instead of present on a day without scheduled lessons', async () => {
    const env = createEnv()
    const saturday = new Date('2026-11-28T15:00:00+05:00')
    const result = await applyAutoCheckIn(env, studentId, saturday, 'face')
    expect(result).toBe('campus_visit')
    const left = await applyAutoCheckOut(env, studentId, new Date('2026-11-28T16:10:00+05:00'), 'hr')
    expect(left).toBe('campus_visit_out')
  })

  it('stores check-in then checkout on a lesson day', async () => {
    const env = createEnv()
    const checkIn = new Date(`${lessonDate}T13:30:00+05:00`)
    const checkOut = new Date(`${lessonDate}T14:40:00+05:00`)
    const inResult = await applyAutoCheckIn(env, studentId, checkIn, 'hr')
    expect(inResult).toContain('present')
  const outResult = await applyAutoCheckOut(env, studentId, checkOut, 'hr')
    expect(outResult).toContain('left_during_lesson')
  })
})