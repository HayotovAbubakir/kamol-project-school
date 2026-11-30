import { groupFeeForMonth, groupFeeHistoryByGroup, parseNullableFee } from '../shared/fees.js'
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

/** Sayt bilan bir xil: guruhlar oyligi − shu oy to‘lovi. Kelajak oyi uchun 0. */
export function monthFeeForStudent({ groups = [], history = [], payments = [], month, year, joinedAt = '' } = {}) {
  const stamp = monthStamp(year, month)
  if (joinedAt && String(joinedAt).slice(0, 7) > stamp) {
    return { month, year, expected: 0, paid: 0, remaining: 0, groups: [] }
  }
  const historyByGroup = groupFeeHistoryByGroup(history)
  const groupLines = groups.map((group) => {
    const personal = parseNullableFee(group.student_fee ?? group.studentFee)
    const monthlyFee = personal != null
      ? personal
      : groupFeeForMonth(group.monthly_fee ?? group.monthlyFee, historyByGroup.get(group.id) || [], month, year)
    return { id: group.id, name: group.name, monthly_fee: monthlyFee }
  })
  const expected = groupLines.reduce((sum, group) => sum + (Number(group.monthly_fee) || 0), 0)
  const paid = payments
    .filter((row) => !row.voided_at && Number(row.month) === Number(month) && Number(row.year) === Number(year))
    .reduce((sum, row) => sum + (Number(row.amount) || 0), 0)
  return {
    month,
    year,
    expected,
    paid,
    remaining: Math.max(0, expected - paid),
    groups: groupLines,
  }
}

function placeholders(count) {
  return Array.from({ length: count }, () => '?').join(', ')
}

async function loadFeeInputs(env, studentIds, month, year) {
  if (!studentIds.length) return { groups: [], history: [], payments: [] }
  const ids = placeholders(studentIds.length)
  const [groupRows, historyRows, paymentRows] = await Promise.all([
    env.DB.prepare(`SELECT gs.student_id, g.id, g.name, g.monthly_fee, gs.monthly_fee AS student_fee
      FROM group_students gs JOIN groups g ON g.id = gs.group_id
      WHERE gs.student_id IN (${ids})`).bind(...studentIds).all(),
    env.DB.prepare(`SELECT h.group_id, h.monthly_fee, h.valid_from
      FROM group_fee_history h
      JOIN group_students gs ON gs.group_id = h.group_id
      WHERE gs.student_id IN (${ids})`).bind(...studentIds).all(),
    env.DB.prepare(`SELECT student_id, amount, month, year, voided_at
      FROM payments WHERE student_id IN (${ids}) AND month = ? AND year = ?`)
      .bind(...studentIds, month, year).all(),
  ])
  return {
    groups: groupRows.results || [],
    history: historyRows.results || [],
    payments: paymentRows.results || [],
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
  const { groups, history, payments } = await loadFeeInputs(env, studentIds, month, year)
  let sent = 0
  let skipped = 0
  for (const row of rows) {
    const fee = monthFeeForStudent({
      groups: groups.filter((group) => group.student_id === row.student_id),
      history,
      payments: payments.filter((item) => item.student_id === row.student_id),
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
