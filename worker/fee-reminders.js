import { groupFeeForMonth, groupFeeHistoryByGroup, parseNullableFee } from '../shared/fees.js'
import { feeWithPauseAndCarry, monthKeysThrough, pauseForStudentMonth } from '../shared/leave.js'
import { feeReminderText } from '../bot/messages.mjs'

export function tashkentFeeMonth(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tashkent',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now).map(({ type, value }) => [type, value]))
  return { year: Number(parts.year), month: Number(parts.month) }
}

function monthStamp(year, month) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`
}

function groupLinesFor(groups, history, month, year) {
  const historyByGroup = groupFeeHistoryByGroup(history)
  return groups.map((group) => {
    const personal = parseNullableFee(group.student_fee ?? group.studentFee)
    const monthlyFee = personal != null
      ? personal
      : groupFeeForMonth(group.monthly_fee ?? group.monthlyFee, historyByGroup.get(group.id) || [], month, year)
    return { id: group.id, name: group.name, monthly_fee: monthlyFee, fee: monthlyFee }
  })
}

/** Sayt bilan bir xil: guruhlar oyligi − sababli pauza − oldingi oydan qolgan haq − shu oy to‘lovi. */
export function monthFeeForStudent({ groups = [], history = [], payments = [], month, year, joinedAt = '', leaves = [], attendance = [], holidays = [], studentId = '' } = {}) {
  const stamp = monthStamp(year, month)
  if (joinedAt && String(joinedAt).slice(0, 7) > stamp) {
    return { month, year, expected: 0, paid: 0, remaining: 0, pause: 0, groups: [] }
  }
  const keys = monthKeysThrough(joinedAt, month, year)
  const chain = keys.map((slot) => {
    const lines = groupLinesFor(groups, history, slot.month, slot.year)
    const expected = lines.reduce((sum, group) => sum + (Number(group.monthly_fee) || 0), 0)
    const pause = leaves.length
      ? pauseForStudentMonth({
        student: { id: studentId || groups[0]?.student_id },
        groups: lines,
        month: slot.month,
        year: slot.year,
        leaves,
        attendance,
        holidays,
      })
      : 0
    const paid = payments
      .filter((row) => !row.voided_at && !row.voidedAt && Number(row.month) === slot.month && Number(row.year) === slot.year)
      .reduce((sum, row) => sum + (Number(row.amount) || 0), 0)
    return { month: slot.month, year: slot.year, expected, pause, paid }
  })
  const settled = feeWithPauseAndCarry(chain).at(-1) || { expected: 0, paid: 0, remaining: 0, pause: 0 }
  return {
    month,
    year,
    expected: settled.expected,
    paid: settled.paid,
    remaining: settled.remaining,
    pause: settled.pause,
    groups: groupLinesFor(groups, history, month, year),
  }
}

function placeholders(count) {
  return Array.from({ length: count }, () => '?').join(', ')
}

async function optionalRows(statement) {
  try {
    return (await statement.all()).results || []
  } catch (error) {
    if (/no such table/i.test(error instanceof Error ? error.message : '')) return []
    throw error
  }
}

async function loadFeeInputs(env, studentIds) {
  if (!studentIds.length) return { groups: [], history: [], payments: [], leaves: [], attendance: [], holidays: [] }
  const ids = placeholders(studentIds.length)
  const [groupRows, historyRows, paymentRows, leaves, attendance, holidays] = await Promise.all([
    env.DB.prepare(`SELECT gs.student_id, g.id, g.name, g.monthly_fee, gs.monthly_fee AS student_fee
      FROM group_students gs JOIN groups g ON g.id = gs.group_id
      WHERE gs.student_id IN (${ids})`).bind(...studentIds).all(),
    env.DB.prepare(`SELECT h.group_id, h.monthly_fee, h.valid_from
      FROM group_fee_history h
      JOIN group_students gs ON gs.group_id = h.group_id
      WHERE gs.student_id IN (${ids})`).bind(...studentIds).all(),
    env.DB.prepare(`SELECT student_id, amount, month, year, voided_at
      FROM payments WHERE student_id IN (${ids})`).bind(...studentIds).all(),
    optionalRows(env.DB.prepare(`SELECT * FROM student_leaves WHERE student_id IN (${ids})`).bind(...studentIds)),
    optionalRows(env.DB.prepare(`SELECT student_id, group_id, date, status, source, checked_in_at
      FROM attendance WHERE student_id IN (${ids})`).bind(...studentIds)),
    optionalRows(env.DB.prepare('SELECT date, group_id FROM school_holidays').bind()),
  ])
  return {
    groups: groupRows.results || [],
    history: historyRows.results || [],
    payments: paymentRows.results || [],
    leaves,
    attendance,
    holidays,
  }
}

export async function sendFeeReminders(env, { now = new Date(), deliver, limit = 25 } = {}) {
  if (typeof deliver !== 'function') return { sent: 0, skipped: 0 }
  const { year, month } = tashkentFeeMonth(now)
  const pending = await env.DB.prepare(`SELECT tl.chat_id, tl.student_id, s.name, s.joined_at
    FROM telegram_links tl
    JOIN students s ON s.id = tl.student_id
    WHERE NOT EXISTS (
      SELECT 1 FROM fee_reminders fr
      WHERE fr.student_id = tl.student_id AND fr.year = ? AND fr.month = ?
    )
    ORDER BY tl.student_id LIMIT ?`).bind(year, month, limit).all()
  const rows = pending.results || []
  if (!rows.length) return { sent: 0, skipped: 0 }

  const studentIds = [...new Set(rows.map((row) => row.student_id))]
  const { groups, history, payments, leaves, attendance, holidays } = await loadFeeInputs(env, studentIds)
  let sent = 0
  let skipped = 0
  for (const row of rows) {
    const fee = monthFeeForStudent({
      studentId: row.student_id,
      groups: groups.filter((group) => group.student_id === row.student_id),
      history,
      payments: payments.filter((item) => item.student_id === row.student_id),
      leaves: leaves.filter((item) => item.student_id === row.student_id),
      attendance: attendance.filter((item) => item.student_id === row.student_id),
      holidays,
      month,
      year,
      joinedAt: row.joined_at,
    })
    let delivered = false
    if (fee.remaining > 0) {
      try {
        delivered = await deliver(row.chat_id, feeReminderText({
          studentName: row.name,
          ...fee,
        }))
      } catch {
        continue
      }
      if (delivered) sent += 1
    } else skipped += 1
    await env.DB.prepare(`INSERT OR IGNORE INTO fee_reminders
      (student_id, year, month, remaining, sent, sent_at)
      VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(row.student_id, year, month, fee.remaining, delivered ? 1 : 0, delivered ? new Date(now).toISOString() : null)
      .run()
  }
  return { sent, skipped }
}
