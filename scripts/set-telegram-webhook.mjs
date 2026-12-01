import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { BOT_COMMANDS } from '../bot/keyboard.mjs'
import { publicOrigin } from '../shared/public-origin.js'
import { telegramMiniAppUrl } from '../shared/telegram-webapp-url.js'

for (const fileName of ['.dev.vars', '.env']) {
  try {
    const raw = await readFile(resolve(import.meta.dirname, '..', fileName), 'utf8')
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const separator = trimmed.indexOf('=')
      if (separator < 1) continue
      const key = trimmed.slice(0, separator).trim()
      const value = trimmed.slice(separator + 1).trim().replace(/^['"]|['"]$/g, '')
      if (!(key in process.env)) process.env[key] = value
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
}

function required(name) {
  const value = String(process.env[name] || '').trim()
  if (!value) throw new Error(`Missing ${name}.`)
  return value
}

const token = required('TELEGRAM_BOT_TOKEN')
const baseUrl = publicOrigin(process.env)
const secret = required('TELEGRAM_WEBHOOK_SECRET')
if (!/^[A-Za-z0-9_-]{1,256}$/.test(secret)) {
  throw new Error('TELEGRAM_WEBHOOK_SECRET must be 1-256 characters using letters, numbers, underscores, or hyphens.')
}

async function telegram(method, payload) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const result = await response.json()
  if (!response.ok || !result.ok) {
    throw new Error(`Telegram ${method} failed (HTTP ${response.status}).`)
  }
}

await telegram('setWebhook', {
  url: `${baseUrl}/api/telegram/webhook`,
  secret_token: secret,
  // callback_query is required for the inline "homework:<id>" selection buttons.
  allowed_updates: ['message', 'callback_query'],
  drop_pending_updates: false,
})
// Buyruqlar faqat shaxsiy chatlarda ko‘rinadi; guruhlardagi eski ro‘yxat tozalanadi.
await telegram('deleteMyCommands', { scope: { type: 'default' } })
await telegram('setMyCommands', { commands: BOT_COMMANDS, scope: { type: 'all_private_chats' } })
await telegram('setChatMenuButton', {
  menu_button: {
    type: 'web_app',
    text: 'Ilovani ochish',
    web_app: { url: telegramMiniAppUrl(process.env, baseUrl) },
  },
})

console.log('Telegram webhook, commands, and Mini App menu configured.')
