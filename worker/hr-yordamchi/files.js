import { hrUtcHeader, hrFilesBaseUrl } from './config.js'
import { hrHosts } from './client.js'
import { hrFetchAuth } from './client.js'

export async function hrGetUploadPresignedId(env, session) {
  const data = await hrFetchAuth(env, '/api/services/upload-access', {
    method: 'POST',
    body: JSON.stringify({ upload_count: 1 }),
  }, session)
  const list = data?.access_token
  const id = Array.isArray(list) ? list[0] : list
  if (!id || typeof id !== 'string') throw new Error('HR upload-access javobi noto‘g‘ri.')
  return id
}

function hrUploadErrorMessage(status, text) {
  if (status === 404 || /Cannot POST/i.test(text)) {
    return 'HR fayl serveri topilmadi. S3 manzilini tekshiring.'
  }
  const plain = String(text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  if (!plain) return `HR rasm yuklash xato (${status}).`
  return `HR rasm yuklash xato (${status}). ${plain.slice(0, 120)}`
}

export async function hrUploadJpeg(env, presignedId, bytes, fileName = 'student.jpg', contentType = 'image/jpeg') {
  let response
  let lastError
  const mime = String(contentType || '').startsWith('image/') ? contentType : 'image/jpeg'
  const hosts = [...new Set([hrFilesBaseUrl(env), ...hrHosts(env)])]
  for (const host of hosts) {
    const form = new FormData()
    form.append('file', new Blob([bytes], { type: mime }), fileName)
    try {
      response = await fetch(`${host}/api/files/upload/presigned-access/${encodeURIComponent(presignedId)}`, {
        method: 'POST',
        headers: { utc: hrUtcHeader(env) },
        body: form,
      })
      if (response.ok) break
      const text = await response.text().catch(() => '')
      lastError = new Error(hrUploadErrorMessage(response.status, text))
      if (response.status !== 404) break
    } catch (error) {
      lastError = error instanceof Error ? error : new Error('HR rasm yuklash xato.')
    }
  }
  if (!response?.ok) throw lastError || new Error('HR rasm yuklash xato.')
  let data
  try {
    data = await response.json()
  } catch {
    throw new Error('HR rasm javobi JSON emas.')
  }
  const fileUuid = extractFileUuid(data, [presignedId])
  if (!fileUuid) {
    console.error('HR upload response', JSON.stringify(data).slice(0, 500))
  }
  return fileUuid
}

const HR_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function uuidFromValue(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return HR_UUID.test(trimmed) ? trimmed : null
}

/** API qaytargan file UUID (S3: `{ data: \"<uuid>\" }`). */
export function extractFileUuid(data, ignoreUuids = []) {
  const ignore = new Set(ignoreUuids.map((id) => String(id).toLowerCase()))
  const pick = (value) => {
    const id = uuidFromValue(value)
    return id && !ignore.has(id.toLowerCase()) ? id : null
  }
  if (pick(data)) return pick(data)
  if (!data || typeof data !== 'object') return null

  const explicit = [
    data.file_id,
    data.file_uuid,
    data.uuid,
    data.id,
    data.employee_img,
    data.data,
    data?.data?.file_id,
    data?.data?.file_uuid,
    data?.data?.uuid,
    data?.data?.id,
    data?.result?.file_id,
    data?.result?.uuid,
    data?.result?.id,
    Array.isArray(data.access_token) ? data.access_token[0] : null,
  ]
  for (const value of explicit) {
    const id = pick(value)
    if (id) return id
  }

  const stack = [data]
  while (stack.length) {
    const node = stack.pop()
    if (Array.isArray(node)) {
      for (const item of node) stack.push(item)
      continue
    }
    if (!node || typeof node !== 'object') continue
    for (const value of Object.values(node)) {
      const id = pick(value)
      if (id) return id
      if (value && typeof value === 'object') stack.push(value)
    }
  }
  return null
}