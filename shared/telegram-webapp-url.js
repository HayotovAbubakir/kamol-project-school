import { publicOrigin } from './public-origin.js'

/** Mini App har doim `/miniapp.html`. Origin yoki to‘liq URL kelishi mumkin. */
export function telegramMiniAppUrl(env, origin) {
  return `${publicOrigin(env, origin)}/miniapp.html`
}

export function isTelegramWebView(userAgent) {
  return /Telegram/i.test(String(userAgent || ''))
}

export function shouldOpenMiniAppFromWebsite(pathname) {
  const path = String(pathname || '/')
  return path === '/' || path === '/login' || path === '/index.html' || path === '/miniapp'
}
