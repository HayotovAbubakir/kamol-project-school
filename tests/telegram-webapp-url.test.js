import { describe, expect, it } from 'vitest'
import { publicOrigin, SCHOOL_ORIGIN } from '../shared/public-origin.js'
import {
  isTelegramWebView,
  shouldOpenMiniAppFromWebsite,
  telegramMiniAppUrl,
} from '../shared/telegram-webapp-url.js'

describe('telegram Mini App URL', () => {
  it('always points at miniapp.html even if the secret is the site origin', () => {
    expect(telegramMiniAppUrl({ TELEGRAM_WEBAPP_URL: 'https://school.test' }, 'https://other.test'))
      .toBe('https://school.test/miniapp.html')
    expect(telegramMiniAppUrl({ TELEGRAM_WEBAPP_URL: 'https://school.test/' }, 'https://other.test'))
      .toBe('https://school.test/miniapp.html')
    expect(telegramMiniAppUrl({ TELEGRAM_WEBAPP_URL: 'https://school.test/miniapp.html' }, 'https://other.test'))
      .toBe('https://school.test/miniapp.html')
    expect(telegramMiniAppUrl({}, 'https://school.test')).toBe('https://school.test/miniapp.html')
  })

  it('ignores the old workers.dev host and uses school.kamolproject.com', () => {
    const stale = 'https://kamol-project-school.hayotovabubakir.workers.dev'
    expect(publicOrigin({ TELEGRAM_WEBAPP_URL: `${stale}/miniapp.html` }, stale)).toBe(SCHOOL_ORIGIN)
    expect(telegramMiniAppUrl({ TELEGRAM_WEBAPP_URL: `${stale}/miniapp.html` }, stale))
      .toBe(`${SCHOOL_ORIGIN}/miniapp.html`)
    expect(publicOrigin({ ALLOWED_ORIGIN: SCHOOL_ORIGIN, TELEGRAM_WEBAPP_URL: stale }, stale)).toBe(SCHOOL_ORIGIN)
  })

  it('sends Telegram webviews on the website login routes into Mini App', () => {
    expect(isTelegramWebView('Mozilla/5.0 Telegram-Android/11.2.0')).toBe(true)
    expect(isTelegramWebView('Mozilla/5.0 Chrome/120.0.0.0')).toBe(false)
    expect(shouldOpenMiniAppFromWebsite('/')).toBe(true)
    expect(shouldOpenMiniAppFromWebsite('/login')).toBe(true)
    expect(shouldOpenMiniAppFromWebsite('/owner')).toBe(false)
  })
})
