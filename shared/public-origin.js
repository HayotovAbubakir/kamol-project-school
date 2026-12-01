/** Production site — workers.dev ishlatilmaydi. */
export const SCHOOL_ORIGIN = 'https://school.kamolproject.com'

export function isDeprecatedWorkersDev(value) {
  try {
    const raw = String(value || '').trim()
    if (!raw) return false
    const host = new URL(raw.includes('://') ? raw : `https://${raw}`).hostname
    return host.endsWith('.workers.dev')
  } catch {
    return false
  }
}

function originOf(value) {
  try {
    const raw = String(value || '').trim()
    if (!raw) return ''
    const origin = new URL(raw.includes('://') ? raw : `https://${raw}`).origin
    if (!origin || origin === 'null' || isDeprecatedWorkersDev(origin)) return ''
    return origin
  } catch {
    return ''
  }
}

/** Bot, Mini App va webhook uchun ochiq domen. Eski workers.dev rad etiladi. */
export function publicOrigin(env, fallback) {
  return originOf(env?.ALLOWED_ORIGIN)
    || originOf(env?.TELEGRAM_WEBAPP_URL)
    || originOf(env?.CLOUDFLARE_API_URL)
    || originOf(fallback)
    || SCHOOL_ORIGIN
}
