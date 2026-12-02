import { monthKey } from './fees.js'

export function parseISODate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''))
  if (!match) return null
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  if (date.getUTCFullYear() !== Number(match[1]) || date.getUTCMonth() + 1 !== Number(match[2])) return null
  return date
}

export function formatISODate(date) {
  return date.toISOString().slice(0, 10)
}

export function addDays(iso, days) {
  const date = parseISODate(iso)
  if (!date) return ''
  date.setUTCDate(date.getUTCDate() + days)
  return formatISODate(date)
}

export function eachDate(start, end, limit = 400) {
  const from = parseISODate(start)
  const to = parseISODate(end)
  if (!from || !to || from > to) return []
  const dates = []
  for (let cursor = new Date(from); cursor <= to && dates.length < limit; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    dates.push(formatISODate(cursor))
  }
  return dates
}

export function daysInMonth(year, month) {
  return new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate()
}

function field(row, camel, snake) {
  return row?.[camel] ?? row?.[snake]
}

export function isHoliday(date, groupId, holidays = []) {
  return (holidays || []).some((row) => {
    if (field(row, 'date', 'date') !== date) return false
    const scope = String(field(row, 'groupId', 'group_id') || '')
    return !scope || scope === groupId
  })
}

function cameBack(row) {
  const status = row?.status
  return status === 'present' || status === 'late' || Boolean(field(row, 'checkedInAt', 'checked_in_at'))
}

/** Kelgan (yoki kechikkan) birinchi kun. Sababli shu kundan oldin tugaydi. */
export function returnDate(leave, attendance = []) {
  const start = field(leave, 'startDate', 'start_date')
  const end = field(leave, 'endDate', 'end_date')
  const studentId = field(leave, 'studentId', 'student_id')
  const groupId = field(leave, 'groupId', 'group_id')
  let earliest = ''
  for (const row of attendance || []) {
    if (field(row, 'studentId', 'student_id') !== studentId) continue
    if (field(row, 'groupId', 'group_id') !== groupId) continue
    const date = row.date
    if (!date || date < start || date > end || !cameBack(row)) continue
    if (!earliest || date < earliest) earliest = date
  }
  return earliest
}

export function effectiveLeaveEnd(leave, attendance = []) {
  const start = field(leave, 'startDate', 'start_date')
  const end = field(leave, 'endDate', 'end_date')
  const back = returnDate(leave, attendance)
  if (!back) return end
  const before = addDays(back, -1)
  if (!before || before < start) return ''
  return before < end ? before : end
}

export function excusedDates(leave, attendance = [], holidays = []) {
  const start = field(leave, 'startDate', 'start_date')
  const end = effectiveLeaveEnd(leave, attendance)
  if (!start || !end) return []
  const studentId = field(leave, 'studentId', 'student_id')
  const groupId = field(leave, 'groupId', 'group_id')
  const overridden = new Set()
  for (const row of attendance || []) {
    if (field(row, 'studentId', 'student_id') !== studentId) continue
    if (field(row, 'groupId', 'group_id') !== groupId) continue
    const source = row.source || ''
    if (['manual', 'face', 'hr'].includes(source) && row.status && row.status !== 'excused') overridden.add(row.date)
  }
  return eachDate(start, end).filter((date) => !isHoliday(date, groupId, holidays) && !overridden.has(date))
}

export function pauseAmount(monthlyFee, year, month, dates) {
  const fee = Number(monthlyFee) || 0
  const days = daysInMonth(year, month)
  if (fee <= 0 || days <= 0) return 0
  const prefix = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`
  const count = (dates || []).filter((date) => String(date).startsWith(prefix)).length
  return Math.round((fee * count) / days)
}

export function pauseForStudentMonth({ student, groups = [], month, year, leaves = [], attendance = [], holidays = [] } = {}) {
  const studentId = student?.id
  if (!studentId) return 0
  let pause = 0
  for (const group of groups || []) {
    const groupLeaves = (leaves || []).filter((leave) => (
      field(leave, 'studentId', 'student_id') === studentId
      && field(leave, 'groupId', 'group_id') === group.id
    ))
    const dates = new Set()
    for (const leave of groupLeaves) {
      for (const date of excusedDates(leave, attendance, holidays)) dates.add(date)
    }
    const fee = Number(group.fee ?? group.monthlyFee ?? group.monthly_fee) || 0
    pause += pauseAmount(fee, year, month, [...dates])
  }
  return pause
}

/** Ortib qolgan to‘lov keyingi oyga o‘tadi — sababli kunlar to‘lovni yondirmaydi. */
export function feeWithPauseAndCarry(months = []) {
  let credit = 0
  return months.map((month) => {
    const pause = Number(month.pause) || 0
    const gross = Math.max(0, (Number(month.expected) || 0) - pause)
    const due = Math.max(0, Math.round(gross - credit))
    credit = Math.round(credit - (gross - due))
    const paid = Number(month.paid) || 0
    const surplus = Math.max(0, Math.round(paid - due))
    credit = Math.round(credit + surplus)
    return {
      ...month,
      pause,
      expected: due,
      paid,
      remaining: Math.max(0, Math.round(due - paid)),
      credit,
    }
  })
}

export function monthKeysThrough(joinedAt, month, year, max = 18) {
  const target = monthKey(month, year)
  let cursorYear = Number(String(joinedAt || '').slice(0, 4))
  let cursorMonth = Number(String(joinedAt || '').slice(5, 7))
  if (!cursorYear || !cursorMonth) {
    cursorYear = Number(year)
    cursorMonth = Number(month)
  }
  const keys = []
  while (keys.length < max) {
    const key = monthKey(cursorMonth, cursorYear)
    if (key > target) break
    keys.push({ year: cursorYear, month: cursorMonth, key })
    cursorMonth += 1
    if (cursorMonth > 12) {
      cursorMonth = 1
      cursorYear += 1
    }
  }
  return keys
}
