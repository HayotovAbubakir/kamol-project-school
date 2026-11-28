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

export function buildYearKeyboard(years) {
  const keyboard = new InlineKeyboard()
  years.forEach((year, index) => {
    keyboard.text(String(year), `davomat:y:${year}`)
    if ((index + 1) % 3 === 0) keyboard.row()
  })
  return keyboard
}

export function buildMonthKeyboard(year, joinedAt, { showBack = false } = {}) {
  const { year: nowYear, month: nowMonth } = tashkentMonthYear()
  const joinPrefix = String(joinedAt || '').slice(0, 7)
  const keyboard = new InlineKeyboard()
  let count = 0
  for (let month = 1; month <= 12; month += 1) {
    const prefix = `${year}-${String(month).padStart(2, '0')}`
    if (joinPrefix && prefix < joinPrefix) continue
    if (year === nowYear && month > nowMonth) continue
    keyboard.text(MONTH_LABELS[month - 1], `davomat:m:${prefix}`)
    count += 1
    if (count % 3 === 0) keyboard.row()
  }
  if (showBack) keyboard.row().text('← Yil tanlash', 'davomat:back')
  return keyboard
}

export function parseDavomatMonthCallback(data) {
  const match = String(data || '').match(/^davomat:m:(\d{4})-(\d{2})$/)
  if (!match) return null
  return { year: Number(match[1]), month: Number(match[2]) }
}

export function parseDavomatYearCallback(data) {
  const match = String(data || '').match(/^davomat:y:(\d{4})$/)
  return match ? Number(match[1]) : null
}