import { InlineKeyboard } from 'grammy'
import { tashkentMonthYear } from './db.mjs'

const MONTH_LABELS = ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'Iyn', 'Iyl', 'Avg', 'Sen', 'Okt', 'Noy', 'Dek']

export function attendanceYears(joinedAt) {
  const { year: nowYear } = tashkentMonthYear()
  const startYear = Number(String(joinedAt || '').slice(0, 4)) || nowYear
  const years = []
  for (let year = nowYear; year >= startYear && years.length < 12; year -= 1) years.push(year)
  return years.length ? years : [nowYear]
}

export function buildYearKeyboard(years, { prefix = 'davomat' } = {}) {
  const keyboard = new InlineKeyboard()
  years.forEach((year, index) => {
    keyboard.text(String(year), `${prefix}:y:${year}`)
    if ((index + 1) % 3 === 0) keyboard.row()
  })
  return keyboard
}

export function buildMonthKeyboard(year, joinedAt, { showBack = false, prefix = 'davomat' } = {}) {
  const { year: nowYear, month: nowMonth } = tashkentMonthYear()
  const joinPrefix = String(joinedAt || '').slice(0, 7)
  const keyboard = new InlineKeyboard()
  let count = 0
  for (let month = 1; month <= 12; month += 1) {
    const value = `${year}-${String(month).padStart(2, '0')}`
    if (joinPrefix && value < joinPrefix) continue
    if (year === nowYear && month > nowMonth) continue
    keyboard.text(MONTH_LABELS[month - 1], `${prefix}:m:${value}`)
    count += 1
    if (count % 3 === 0) keyboard.row()
  }
  if (showBack) keyboard.row().text('← Yil tanlash', `${prefix}:back`)
  return keyboard
}

export function parseMonthPickerCallback(data) {
  const match = String(data || '').match(/^(davomat|tashrif):(y:(\d{4})|m:(\d{4})-(\d{2})|back)$/)
  if (!match) return null
  const kind = match[1]
  if (match[2] === 'back') return { kind, action: 'back' }
  if (match[3]) return { kind, action: 'year', year: Number(match[3]) }
  return { kind, action: 'month', year: Number(match[4]), month: Number(match[5]) }
}

export function parseDavomatMonthCallback(data) {
  const parsed = parseMonthPickerCallback(data)
  return parsed?.kind === 'davomat' && parsed.action === 'month'
    ? { year: parsed.year, month: parsed.month }
    : null
}

export function parseDavomatYearCallback(data) {
  const parsed = parseMonthPickerCallback(data)
  return parsed?.kind === 'davomat' && parsed.action === 'year' ? parsed.year : null
}
