/** Mini App har doim `/miniapp.html`. Origin yoki to‘liq URL kelishi mumkin. */
export function telegramMiniAppUrl(env, origin) {
  const fallbackOrigin = String(origin || 'https://localhost').replace(/\/+$/, '')
  const raw = String(env?.TELEGRAM_WEBAPP_URL || fallbackOrigin).trim()
  try {
    const url = new URL(raw.includes('://') ? raw : `https://${raw}`)
    url.pathname = '/miniapp.html'
    url.search = ''
    url.hash = ''
    return url.toString()
  } catch {
    return `${fallbackOrigin}/miniapp.html`
  }
}

export function isTelegramWebView(userAgent) {
  return /Telegram/i.test(String(userAgent || ''))
}

export function shouldOpenMiniAppFromWebsite(pathname) {
  const path = String(pathname || '/')
  return path === '/' || path === '/login' || path === '/index.html' || path === '/miniapp'
}
