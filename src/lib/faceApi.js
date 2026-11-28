import { authJson } from './cloudflare.js'

const studentPath = (studentId) => `/api/students/${encodeURIComponent(studentId)}/faces`

const FACE_EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/bmp': '.bmp',
  'image/heic': '.heic',
  'image/heif': '.heic',
  'image/avif': '.avif',
  'image/tiff': '.tiff',
  'image/x-icon': '.ico',
}

function extensionForBlob(blob) {
  if (blob instanceof File && /\.[a-z0-9]+$/i.test(blob.name || '')) {
    const ext = blob.name.slice(blob.name.lastIndexOf('.'))
    if (ext.toLowerCase() !== '.svg') return ext
  }
  return FACE_EXT[blob.type] || '.img'
}

export const faceApi = {
  async overview() {
    return (await authJson('/api/face/overview')).data
  },
  async details(studentId) {
    return (await authJson(studentPath(studentId))).data
  },
  async upload(studentId, angle, blob) {
    const form = new FormData()
    form.set('angle', angle)
    form.set('file', blob instanceof File ? blob : new File([blob], `${angle}${extensionForBlob(blob)}`, { type: blob.type || 'application/octet-stream' }))
    return (await authJson(studentPath(studentId), { method: 'POST', body: form, fallbackError: 'Rasmni yuklab bo‘lmadi.' })).data
  },
  /** Olingan barcha burchaklarni ketma-ket yuklaydi; oxirgi holatni qaytaradi. */
  async uploadShots(studentId, shots) {
    for (const [angle, shot] of Object.entries(shots || {})) {
      if (shot?.blob) await faceApi.upload(studentId, angle, shot.blob)
    }
    return faceApi.details(studentId)
  },
  async remove(studentId, photoId) {
    return (await authJson(`${studentPath(studentId)}/${encodeURIComponent(photoId)}`, { method: 'DELETE' })).data
  },
  async resync(studentId) {
    return (await authJson(`${studentPath(studentId)}/sync`, { method: 'POST', body: {} })).data
  },
  async finalize(date) {
    return (await authJson('/api/face/attendance/finalize', { method: 'POST', body: date ? { date } : {} })).data
  },
  devices: {
    async list() {
      return (await authJson('/api/face/devices')).data || []
    },
    async create(device) {
      return (await authJson('/api/face/devices', { method: 'POST', body: device, fallbackError: 'Qurilmani qo‘shib bo‘lmadi.' })).data
    },
    async action(id, action) {
      return (await authJson(`/api/face/devices/${encodeURIComponent(id)}`, { method: 'POST', body: { action } })).data
    },
  },
}

export function isFaceLockedError(error) {
  return /FACE_ID_LOCKED/.test(String(error?.message || error || ''))
}
