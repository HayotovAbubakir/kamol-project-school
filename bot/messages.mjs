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

function formatDayMonth(value) {
  const [, month, day] = String(value || '').slice(0, 10).split('-')
  return month && day ? `${day}.${month}` : String(value || '—')
}

function tashkentTodayIso(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tashkent',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

function nextCalendarDate(iso) {
  const date = new Date(`${String(iso).slice(0, 10)}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

const WEEKDAY_ORDER = ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba', 'Yakshanba']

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

function humanizeAttendanceNote(note) {
  const text = String(note || '').trim()
  if (!text) return ''
  if (text === 'Darsdan juda erta keldi') return 'Erta keldi'
  if (text === 'Dars tugagach keldi') return 'Darsdan keyin keldi'
  return text
}

export function attendanceMonthText(rows, year, month) {
  const title = `${monthLabel(month)} ${year}`
  if (!rows.length) return `Davomat · ${title}\n\nBu oyda yozuv yo‘q.`
  const lines = rows.map((row) => {
    const status = STATUS[row.status] || row.status
    const group = row.groups?.name || row.group_name || '—'
    const arrived = visitClock(row.checked_in_at || row.checkedInAt)
    const late = Number(row.late_minutes ?? row.lateMinutes) || 0
    const bits = [group, status]
    if (arrived) bits.push(arrived)
    if (row.status === 'late' && late > 0) bits.push(`${late} daqiqa`)
    const note = humanizeAttendanceNote(row.note)
    return [`${lessonWeekday(row.date)}, ${formatDayMonth(row.date)}`, bits.join(' · '), note].filter(Boolean).join('\n')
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
  const title = `${monthLabel(month)} ${year}`
  if (!rows.length) {
    return `Tashriflar · ${title}\n\nDars bo‘lmagan kunlarda maktabga kelish yo‘q.`
  }
  const lines = rows.map((row) => {
    const arrived = visitClock(row.checked_in_at || row.checkedInAt)
    const left = visitClock(row.checked_out_at || row.checkedOutAt)
    const parts = []
    if (arrived) parts.push(`keldi ${arrived}`)
    if (left) parts.push(`ketdi ${left}`)
    return `${lessonWeekday(row.date)}, ${formatDayMonth(row.date)} — ${parts.join(' · ') || 'tashrif'}`
  })
  return [`Tashriflar · ${title}`, 'Dars bo‘lmagan kunlardagi kelish-ketish.', '', ...lines].join('\n')
}

function lessonWeekday(date) {
  const weekdays = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba']
  const parsedDate = new Date(`${date}T12:00:00Z`)
  return Number.isNaN(parsedDate.getTime()) ? '' : weekdays[parsedDate.getUTCDay()]
}

function lessonClock(lesson) {
  return `${lesson.startTime || '—'}–${lesson.endTime || '—'}`
}

function dayLabel(date, today) {
  const weekday = lessonWeekday(date)
  const when = date === today ? 'Bugun' : date === nextCalendarDate(today) ? 'Ertaga' : weekday
  const prefix = date === today || date === nextCalendarDate(today) ? `${when}, ${weekday}` : weekday
  return `${prefix} ${formatDayMonth(date)}`
}

function lessonChangeLabel(lesson) {
  if (lesson.status === 'cancelled') return 'bekor qilingan'
  if (lesson.status === 'rescheduled') {
    return lesson.newDate ? `ko‘chirildi → ${formatDayMonth(lesson.newDate)}` : 'ko‘chirildi'
  }
  if (lesson.status === 'changed') return 'o‘zgartirilgan'
  return ''
}

export function scheduleText(rows, now = new Date()) {
  if (!rows.length) return 'Yaqin 14 kunda dars yo‘q.'
  const today = tashkentTodayIso(now)
  const groups = new Map()
  const seen = new Set()
  for (const lesson of rows) {
    if (['cancelled', 'rescheduled'].includes(lesson.status)) continue
    const weekday = lessonWeekday(lesson.date)
    const group = lesson.groupName || 'Guruh'
    const key = `${group}|${weekday}|${lesson.startTime || ''}|${lesson.endTime || ''}`
    if (seen.has(key)) continue
    seen.add(key)
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group).push({ weekday, startTime: lesson.startTime, endTime: lesson.endTime })
  }
  for (const slots of groups.values()) {
    slots.sort((left, right) => WEEKDAY_ORDER.indexOf(left.weekday) - WEEKDAY_ORDER.indexOf(right.weekday)
      || String(left.startTime || '').localeCompare(String(right.startTime || '')))
  }

  const patternLines = []
  for (const [group, slots] of groups) {
    if (patternLines.length) patternLines.push('')
    patternLines.push(group, 'Har hafta:')
    for (const slot of slots) patternLines.push(`• ${slot.weekday} · ${lessonClock(slot)}`)
  }

  const next = rows.find((lesson) => lesson.date >= today && !['cancelled', 'rescheduled'].includes(lesson.status))
  const nextLines = next
    ? ['', 'Keyingi dars', `${dayLabel(next.date, today)} · ${lessonClock(next)}${next.groupName ? ` · ${next.groupName}` : ''}`]
    : []

  const changes = rows.filter((lesson) => ['cancelled', 'rescheduled', 'changed'].includes(lesson.status))
  const changeLines = changes.length
    ? ['', 'O‘zgarishlar', ...changes.map((lesson) => {
      const extra = lesson.reason ? `\n  Sabab: ${lesson.reason}` : ''
      return `• ${lessonWeekday(lesson.date)} ${formatDayMonth(lesson.date)} · ${lessonClock(lesson)} · ${lesson.groupName || '—'} — ${lessonChangeLabel(lesson)}${extra}`
    })]
    : []

  if (!patternLines.length && !next && !changes.length) return 'Yaqin 14 kunda dars yo‘q.'
  return [...patternLines, ...nextLines, ...changeLines].join('\n').trim()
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
