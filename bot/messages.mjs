const STATUS = {
  present: 'Keldi',
  late: 'Kechikdi',
  absent: 'Kelmadi',
}

const METHOD = {
  cash: 'naqd',
  card: 'karta',
  transfer: 'o‘tkazma',
}

export function formatMoney(amount) {
  const n = Math.round(Number(amount) || 0)
  return `${n.toLocaleString('uz-UZ')} so‘m`
}

export function formatDateTime(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10)
  return new Intl.DateTimeFormat('uz-UZ', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Asia/Tashkent',
  }).format(d)
}

const MONTHS = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr']

export function monthLabel(month) {
  return MONTHS[Number(month) - 1] || String(month)
}

function formatDateOnly(value) {
  const [year, month, day] = String(value || '').slice(0, 10).split('-')
  return year && month && day ? `${day}.${month}.${year}` : String(value || '—')
}

export function menuText() {
  return 'Kerakli bo‘limni tanlang.'
}

export function welcomeAskLogin() {
  return 'Avval loginni yuboring. Keyin parolni so‘rayman.'
}

export function linkedOk(student) {
  return [
    `Bog‘landi: ${student.name}`,
    '',
    menuText(),
  ].join('\n')
}

export function alreadyLinked(student) {
  return [
    `Siz allaqachon bog‘langansiz: ${student.name}`,
    '',
    menuText(),
  ].join('\n')
}

export function needLink() {
  return 'Avval loginni yuboring. Boshlash: /start'
}

export function unlinked() {
  return 'Bog‘lanish uzildi. Qayta ulash: /start'
}

export function statusText({ student, groups, expected, paid, remaining, month, year }) {
  const groupLines = groups.length
    ? groups.map((g) => `• ${g.name} — ${formatMoney(g.monthly_fee)}`).join('\n')
    : '• Guruh yo‘q'
  return [
    `${student.name} · ${monthLabel(month)} ${year}`,
    '',
    groupLines,
    '',
    `Kerak: ${formatMoney(expected)}`,
    `To‘langan: ${formatMoney(paid)}`,
    remaining > 0 ? `Qarz: ${formatMoney(remaining)}` : 'To‘liq to‘langan ✅',
  ].join('\n')
}

export function attendanceMonthText(rows, year, month) {
  const title = `${String(month).padStart(2, '0')}.${year}`
  if (!rows.length) return `Davomat · ${title}\n\nBu oyda yozuv yo‘q.`
  const lines = rows.map((row) => {
    const status = STATUS[row.status] || row.status
    const group = row.groups?.name || '—'
    return `${formatDateOnly(row.date)} — ${status} (${group})${row.note ? `\n  Izoh: ${row.note}` : ''}`
  })
  return [`Davomat · ${title}`, '', ...lines].join('\n')
}

function visitClock(iso) {
  if (!iso) return ''
  return new Intl.DateTimeFormat('uz-UZ', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Asia/Tashkent',
  }).format(new Date(iso))
}

export function campusVisitsMonthText(rows, year, month) {
  const title = `${String(month).padStart(2, '0')}.${year}`
  if (!rows.length) {
    return `Tashriflar · ${title}\n\nDars bo‘lmagan kunlarda maktabga kelish yo‘q.`
  }
  const lines = rows.map((row) => {
    const arrived = visitClock(row.checked_in_at || row.checkedInAt)
    const left = visitClock(row.checked_out_at || row.checkedOutAt)
    const parts = []
    if (arrived) parts.push(`keldi ${arrived}`)
    if (left) parts.push(`ketdi ${left}`)
    return `${formatDateOnly(row.date)} — ${parts.join(' · ') || 'tashrif'}`
  })
  return [`Tashriflar · ${title}`, 'Dars bo‘lmagan kunlardagi kelish-ketish.', '', ...lines].join('\n')
}

function lessonWeekday(date) {
  const weekdays = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba']
  const parsedDate = new Date(`${date}T12:00:00Z`)
  return Number.isNaN(parsedDate.getTime()) ? '' : weekdays[parsedDate.getUTCDay()]
}

export function scheduleText(rows) {
  if (!rows.length) return 'Yaqin 14 kunda dars yo‘q.'
  const pattern = []
  const seen = new Set()
  for (const lesson of rows) {
    if (['cancelled', 'rescheduled'].includes(lesson.status)) continue
    const weekday = lessonWeekday(lesson.date)
    const key = `${weekday}|${lesson.startTime || ''}|${lesson.endTime || ''}|${lesson.groupName || ''}`
    if (seen.has(key)) continue
    seen.add(key)
    pattern.push(`• ${weekday} · ${lesson.startTime || '—'}–${lesson.endTime || '—'} · ${lesson.groupName || '—'}`)
  }
  const lines = rows.map((lesson) => {
    const date = lesson.date || ''
    const weekday = lessonWeekday(date)
    const status = lesson.status === 'cancelled'
      ? ' · BEKOR QILINGAN'
      : lesson.status === 'rescheduled'
        ? ` · KO‘CHIRILDI${lesson.newDate ? ` → ${formatDateOnly(lesson.newDate)}` : ''}`
        : lesson.status === 'changed' ? ' · O‘ZGARTIRILGAN' : ''
    return `• ${weekday} ${formatDateOnly(date)} · ${lesson.startTime || '—'}–${lesson.endTime || '—'} · ${lesson.groupName}${status}${lesson.reason ? `\n  Sabab: ${lesson.reason}` : ''}`
  })
  return [
    ...(pattern.length ? ['Haftalik dars (har hafta takrorlanadi)', ...pattern, ''] : []),
    'Yaqin darslar',
    ...lines,
  ].join('\n')
}

/** To‘lov yozuvida guruh saqlanmaydi — faqat qaysi oy uchun va qanday to‘langani ko‘rsatiladi. */
export function paymentsText(rows) {
  if (!rows.length) return 'To‘lov yo‘q.'
  const total = rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0)
  const lines = rows.map((row) => {
    const method = METHOD[row.method] ? ` (${METHOD[row.method]})` : ''
    return `• ${String(row.month).padStart(2, '0')}.${row.year} — ${formatMoney(row.amount)}${method} · ${formatDateTime(row.paid_at).slice(0, 10)}`
  })
  return [`To‘lovlar · jami ${formatMoney(total)}`, '', ...lines].join('\n')
}

export function attendancePush({ studentName, groupName, status, date, note }) {
  const label = STATUS[status] || status
  const parts = [
    `${studentName} — ${label}`,
    `${formatDateOnly(date)} · ${groupName || '—'}`,
  ]
  if (note) parts.push(note)
  return parts.join('\n')
}

export function paymentPush({ studentName, amount, month, year }) {
  return [
    `To‘lov qabul qilindi ✅`,
    `${studentName} — ${formatMoney(amount)}`,
    `${monthLabel(month)} ${year}`,
  ].join('\n')
}

export function feeReminderText({ studentName, groups = [], expected, paid, remaining, month, year }) {
  const groupLines = groups.filter((group) => Number(group.monthly_fee) > 0).length
    ? groups.filter((group) => Number(group.monthly_fee) > 0)
      .map((group) => `• ${group.name} — ${formatMoney(group.monthly_fee)}`).join('\n')
    : '• Guruh yo‘q'
  return [
    'Oylik to‘lov eslatmasi',
    `${studentName} · ${monthLabel(month)} ${year}`,
    '',
    groupLines,
    '',
    `Kerak: ${formatMoney(expected)}`,
    `To‘langan: ${formatMoney(paid)}`,
    `Qarz: ${formatMoney(remaining)}`,
    '',
    'To‘lovni qabulxonaga amalga oshiring.',
  ].join('\n')
}
