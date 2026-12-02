import { describe, expect, it } from 'vitest'
import {
  excusedDates,
  feeWithPauseAndCarry,
  isHoliday,
  pauseAmount,
  pauseForStudentMonth,
} from '../shared/leave.js'
import { monthFeeForStudent } from '../worker/fee-reminders.js'

const leave = {
  studentId: 'stu-1',
  groupId: 'g1',
  startDate: '2026-12-01',
  endDate: '2026-12-07',
  reason: 'oyog‘i sinigan',
}

describe('excused leave', () => {
  it('stops the excuse the day the student comes back', () => {
    const dates = excusedDates(leave, [
      { studentId: 'stu-1', groupId: 'g1', date: '2026-12-04', status: 'present', source: 'manual' },
    ])
    expect(dates).toEqual(['2026-12-01', '2026-12-02', '2026-12-03'])
  })

  it('skips a holiday and a manually changed day', () => {
    const dates = excusedDates(leave, [
      { studentId: 'stu-1', groupId: 'g1', date: '2026-12-02', status: 'absent', source: 'manual' },
    ], [{ date: '2026-12-03', groupId: '' }])
    expect(dates).not.toContain('2026-12-02')
    expect(dates).not.toContain('2026-12-03')
    expect(isHoliday('2026-12-03', 'g1', [{ date: '2026-12-03', groupId: '' }])).toBe(true)
  })

  it('pauses a paid month and carries the unused amount forward', () => {
    expect(pauseAmount(150_000, 2026, 12, [
      '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05',
    ])).toBe(Math.round((150_000 * 5) / 31))
    const pause = pauseForStudentMonth({
      student: { id: 'stu-1' },
      groups: [{ id: 'g1', fee: 150_000 }],
      month: 12,
      year: 2026,
      leaves: [leave],
      attendance: [],
      holidays: [],
    })
    const [december, january] = feeWithPauseAndCarry([
      { expected: 150_000, pause, paid: 150_000 },
      { expected: 150_000, pause: 0, paid: 0 },
    ])
    expect(december.remaining).toBe(0)
    expect(december.credit).toBe(pause)
    expect(january.expected).toBe(150_000 - pause)
    expect(january.remaining).toBe(150_000 - pause)
  })

  it('reduces the monthly debt while the student is excused', () => {
    const fee = monthFeeForStudent({
      studentId: 'stu-1',
      groups: [{ id: 'g1', name: 'Starter01', monthly_fee: 150_000, student_id: 'stu-1' }],
      payments: [{ amount: 150_000, month: 12, year: 2026 }],
      leaves: [{
        student_id: 'stu-1',
        group_id: 'g1',
        start_date: '2026-12-01',
        end_date: '2026-12-05',
      }],
      month: 12,
      year: 2026,
      joinedAt: '2026-12-01',
    })
    const pause = Math.round((150_000 * 5) / 31)
    expect(fee.pause).toBe(pause)
    expect(fee.remaining).toBe(0)
    expect(fee.expected).toBe(150_000 - pause)
  })
})
