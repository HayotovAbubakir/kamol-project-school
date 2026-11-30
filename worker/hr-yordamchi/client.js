import { hrBaseUrl, hrUtcHeader } from './config.js'

const DEFAULT_TIMEOUT_MS = 25_000

export class HrApiError extends Error {
  constructor(message, { status = 0, body = '' } = {}) {
    super(message)
    this.name = 'HrApiError'
    this.status = status
    this.body = body
  }
}

/** Login qaysi API hostida muvaffaqiyatli bo‘lsa, token faqat shu hostda ishlatiladi. */
export async function hrLogin(env) {
  const login = env.HR_YORDAMCHI_LOGIN
  const password = env.HR_YORDAMCHI_PASSWORD
  if (!login || !password) throw new HrApiError('HR login sozlanmagan.')
  let lastError
  for (const host of hrHosts(env)) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS)
    try {
      const response = await fetch(`${host}/api/auth/login`, {
        method: 'POST',
        headers: {
          utc: hrUtcHeader(env),
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ employee_login: login, employee_password: password }),
        signal: controller.signal,
      })
      if (response.status === 401) {
        const text = await response.text().catch(() => '')
        lastError = new HrApiError(loginErrorMessage(text), { status: 401, body: text.slice(0, 500) })
        continue
      }
      if (!response.ok) {
        const text = await response.text().catch(() => '')
        lastError = new HrApiError(hrErrorLabel(response.status, text), { status: response.status, body: text.slice(0, 500) })
        continue
      }
      const data = await readJson(response)
      const token = data?.token
      if (!token || typeof token !== 'string') {
        lastError = new HrApiError('HR token olinmadi.')
        continue
      }
      return { token, apiHost: host }
    } catch (error) {
      if (error?.name === 'AbortError') lastError = new HrApiError('HR API vaqti tugadi.')
      else lastError = error instanceof Error ? error : new HrApiError('HR API ulanmadi.')
    } finally {
      clearTimeout(timer)
    }
  }
  throw lastError instanceof Error ? lastError : new HrApiError('HR ga ulanib bo‘lmadi.')
}

export async function hrFetch(env, path, { method = 'GET', body, token, apiHost } = {}) {
  const response = await hrFetchRaw(env, path, { method, body, token, apiHost })
  return readJson(response)
}

/** 401 bo‘lsa bir marta qayta login. */
export async function hrFetchAuth(env, path, options, session) {
  try {
    return await hrFetch(env, path, { ...options, token: session.token, apiHost: session.apiHost })
  } catch (error) {
    if (!(error instanceof HrApiError) || error.status !== 401) throw error
    const fresh = await hrLogin(env)
    return await hrFetch(env, path, { ...options, token: fresh.token, apiHost: fresh.apiHost })
  }
}

export function hrHosts(env) {
  const hosts = [hrBaseUrl(env)]
  const fallback = String(env.HR_YORDAMCHI_API_FALLBACK_URL || '').trim().replace(/\/$/, '')
  if (fallback && !hosts.includes(fallback)) hosts.push(fallback)
  return hosts
}

async function hrFetchRaw(env, path, { method = 'GET', body, token, skipAuth = false, apiHost = null } = {}) {
  const suffix = path.startsWith('/') ? path : `/${path}`
  const hosts = apiHost ? [apiHost] : hrHosts(env)
  let lastError
  for (const host of hosts) {
    const url = `${host}${suffix}`
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS)
    try {
      const headers = {
        utc: hrUtcHeader(env),
        Accept: 'application/json',
      }
      if (body != null) headers['Content-Type'] = 'application/json'
      if (!skipAuth && token) headers.Authorization = token
      const response = await fetch(url, { method, headers, body, signal: controller.signal })
      if (response.status === 401) {
        const text = await response.text().catch(() => '')
        throw new HrApiError(hrErrorLabel(401, text), { status: 401, body: text.slice(0, 500) })
      }
      if (!response.ok) {
        const text = await response.text().catch(() => '')
        throw new HrApiError(hrErrorLabel(statusFromResponse(response), text), {
          status: response.status,
          body: text.slice(0, 500),
        })
      }
      return response
    } catch (error) {
      if (error?.name === 'AbortError') lastError = new HrApiError('HR API vaqti tugadi.')
      else lastError = error
    } finally {
      clearTimeout(timer)
    }
  }
  throw lastError instanceof Error ? lastError : new HrApiError('HR API ulanmadi.')
}

async function readJson(response) {
  const text = await response.text()
  if (!String(text || '').trim()) return null
  try {
    return JSON.parse(text)
  } catch {
    throw new HrApiError('HR javobi JSON emas.')
  }
}

function statusFromResponse(response) {
  return Number(response?.status || 0) || 0
}

function parseHrErrorBody(text) {
  const trimmed = String(text || '').trim()
  if (!trimmed) return ''
  try {
    const data = JSON.parse(trimmed)
    if (typeof data === 'string') return data.trim()
    const fields = [data.message, data.error, data.detail, data.data]
    for (const value of fields) {
      if (typeof value === 'string' && value.trim()) return value.trim()
    }
  } catch {
    const plain = trimmed.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    if (plain && !plain.startsWith('<')) return plain.slice(0, 200)
  }
  return ''
}

function loginErrorMessage(bodyText) {
  const detail = parseHrErrorBody(bodyText)
  return detail
    ? `HR login rad etildi. ${detail}`
    : 'HR login yoki parol noto‘g‘ri (yoki faqat bitta API domenida ishlaydi).'
}

function hrErrorLabel(status, bodyText) {
  const detail = parseHrErrorBody(bodyText)
  const raw = `${detail} ${bodyText}`.toLowerCase()
  if (/phone number already exists|main phone number already exists/i.test(raw)) {
    return 'HR: asosiy telefon raqami HR da allaqachon bor (ota-ona yoki boshqa o‘quvchi).'
  }
  if (status === 401) {
    if (/phone number already exists|main phone number already exists/i.test(raw)) {
      return 'HR: asosiy telefon raqami HR da allaqachon bor (ota-ona yoki boshqa o‘quvchi).'
    }
    return detail ? `HR autentifikatsiya rad etildi. ${detail}` : 'HR autentifikatsiya rad etildi (token yoki login).'
  }
  if (status === 403) {
    const hint = detail || 'Ruxsat yo‘q (HR rol/filial yoki manzil UUID).'
    return `HR API xato (403). ${hint}`
  }
  if (detail) return `HR API xato (${status || '?'}). ${detail}`
  return `HR API xato (${status || '?'}).`
}

/** Cron/UI uchun qisqa xato matni. */
export function hrReadableError(error) {
  if (error instanceof HrApiError) return error.message
  if (error instanceof Error) return error.message.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500)
  return 'sync_failed'
}