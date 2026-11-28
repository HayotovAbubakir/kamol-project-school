import { applyAutoCheckIn, applyAutoCheckOut } from '../attendance-auto.js'

/** HR checkIn → attendance (manual yozuvga tegmaydi). */
export async function applyHrCheckIn(env, studentId, scannedAt) {
  return applyAutoCheckIn(env, studentId, scannedAt, 'hr')
}

/** HR checkOut → faqat kelgan yozuvga chiqish vaqti/izoh. */
export async function applyHrCheckOut(env, studentId, scannedAt) {
  return applyAutoCheckOut(env, studentId, scannedAt, 'hr')
}