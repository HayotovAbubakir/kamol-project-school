const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000

export function tashkentClock(date) {
  const shifted = new Date(date.getTime() + TASHKENT_OFFSET_MS)
  return {
    date: shifted.toISOString().slice(0, 10),
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
    time: shifted.toISOString().slice(11, 16),
  }
}