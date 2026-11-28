const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000

export function tashkentClock(date) {
  const shifted = new Date(date.getTime() + TASHKENT_OFFSET_MS)
  return {
    date: shifted.toISOString().slice(0, 10),
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
    time: shifted.toISOString().slice(11, 16),
  }
}

export function tashkentTimeLabel(iso) {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('uz-UZ', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Asia/Tashkent',
  }).format(date)
}