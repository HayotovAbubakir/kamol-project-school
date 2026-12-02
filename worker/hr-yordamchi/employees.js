import { hrConfigIds } from './config.js'
import { HrApiError, hrFetchAuth } from './client.js'
import { hrBranchAddressIds } from './branch-address.js'

function splitName(full) {
  const parts = String(full || '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return { firstName: 'Oquvchi', lastName: '-' }
  if (parts.length === 1) return { firstName: parts[0], lastName: '-' }
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') }
}

function phoneDigits(phone) {
  const digits = String(phone || '').replace(/\D/g, '')
  if (digits.length === 9) return `998${digits}`
  if (digits.startsWith('998') && digits.length >= 12) return digits.slice(0, 12)
  return digits || ''
}

/** O‘quvchi raqami: 998 dan keyin har qanday 2 xonali kod. HR rad etsa "null". */
export function hrContactPhone(phone) {
  const digits = phoneDigits(phone)
  return /^998\d{9}$/.test(digits) ? digits : 'null'
}

export function isHrPhonePatternError(error) {
  const raw = `${error?.message || ''} ${error?.body || ''}`
  return /employee_(main|optional)_phone_number/i.test(raw) && /pattern|match/i.test(raw)
}

/** HR main telefoni noyob bo‘lishi kerak; o‘quvchi raqamidan mustaqil. */
export function uniqueHrMainPhone(studentId) {
  const raw = String(studentId).replace(/-/g, '')
  let acc = 0
  for (const ch of raw) acc = (acc * 33 + ch.charCodeAt(0)) >>> 0
  const tail = String(acc % 10_000_000).padStart(7, '0')
  return `99890${tail}`
}

function isPhoneDuplicateError(error) {
  const raw = `${error?.message || ''} ${error?.body || ''}`.toLowerCase()
  return /phone number already exists|main phone number already exists/i.test(raw)
}

function isRegionNotFoundError(error) {
  const raw = `${error?.message || ''} ${error?.body || ''}`.toLowerCase()
  return /region not found/.test(raw)
}

function applyAddressFields(body, address) {
  if (address.regionId) body.region_id = address.regionId
  if (address.districtId) body.district_id = address.districtId
  if (address.streetId) body.street_id = address.streetId
}

async function postEmployeeCreate(env, session, body) {
  return hrFetchAuth(env, '/api/employees/create', {
    method: 'POST',
    body: JSON.stringify(body),
  }, session)
}

export async function hrFindEmployeeId(env, session, search) {
  const term = String(search || '').trim()
  if (!term) return null
  const rows = await hrSearchEmployees(env, session, term, { limit: 5 })
  const id = rows[0]?.employee_id
  return typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) ? id : null
}

export async function hrSearchEmployees(env, session, search, { page = 1, limit = 50 } = {}) {
  const data = await hrFetchAuth(env, `/api/employees/search-filter?page=${page}&limit=${limit}`, {
    method: 'POST',
    body: JSON.stringify({ search: String(search || '').trim() }),
  }, session)
  return Array.isArray(data?.data) ? data.data : []
}

export async function hrListEmployeesPage(env, session, { page = 1, limit = 50 } = {}) {
  const data = await hrFetchAuth(env, `/api/employees?page=${page}&limit=${limit}`, { method: 'GET' }, session)
  return {
    rows: Array.isArray(data?.data) ? data.data : [],
    totalPage: Number(data?.total_page) || 1,
  }
}

export async function hrUpdateEmployeePhoto(env, session, employeeId, fileUuid) {
  await hrFetchAuth(env, `/api/employees/update/${encodeURIComponent(employeeId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ employee_img: fileUuid }),
  }, session)
}

export async function hrDeleteEmployee(env, session, employeeId) {
  if (!employeeId) return
  try {
    await hrFetchAuth(env, `/api/employees/delete/${encodeURIComponent(employeeId)}`, {
      method: 'DELETE',
    }, session)
  } catch (error) {
    if (error instanceof HrApiError && (error.status === 404 || error.status === 410)) return
    throw error
  }
}

function defaultBirthDate(env) {
  return String(env.HR_DEFAULT_BIRTH_DATE || '01.01.2010').trim()
}

function defaultGender(env) {
  const raw = String(env.HR_DEFAULT_GENDER ?? 'true').trim().toLowerCase()
  return raw === 'false' || raw === '0' ? false : true
}

const EMP_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const STUDENT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function kamolStudentDescription(studentId) {
  return `Kamol School student ${studentId}`
}

export function studentIdFromHrDescription(description) {
  const match = String(description || '').trim().match(/^Kamol School student ([0-9a-f-]{36})$/i)
  const id = match?.[1]
  return id && STUDENT_UUID.test(id) ? id : null
}

export function extractEmployeeId(data) {
  const pick = (value) => (typeof value === 'string' && EMP_UUID.test(value.trim()) ? value.trim() : null)
  if (!data || typeof data !== 'object') return pick(data)
  const explicit = [
    data.employee_id,
    data.id,
    data.data,
    data?.data?.employee_id,
    data?.data?.id,
    data?.result?.employee_id,
    data?.result?.id,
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
    for (const [key, value] of Object.entries(node)) {
      if (/employee_id|^id$/i.test(key)) {
        const id = pick(value)
        if (id) return id
      }
      if (value && typeof value === 'object') stack.push(value)
    }
  }
  return null
}

export async function hrCreateEmployeeForStudent(env, session, { student, login, fileUuid }) {
  const ids = hrConfigIds(env)
  const { firstName, lastName } = splitName(student.name)
  const password = crypto.randomUUID().replace(/-/g, '').slice(0, 14) + '1a'
  const loginName = login || `ks_${String(student.id).replace(/-/g, '').slice(0, 24)}`
  const body = {
    employee_first_name: firstName,
    employee_last_name: lastName,
    employee_father_name: String(student.patronymic || '').trim() || '-',
    employee_birth_date: defaultBirthDate(env),
    employee_gender: defaultGender(env),
    employee_main_phone_number: uniqueHrMainPhone(student.id),
    employee_optional_phone_number: hrContactPhone(student.phone),
    employee_phone_number_enabled_sms: [],
    employee_is_admin: false,
    employee_login: loginName,
    employee_password: password,
    employee_img: fileUuid,
    employee_home_number: '-',
    employee_description: kamolStudentDescription(student.id),
    role_id: ids.roleId,
    workshift_id: ids.workshiftId,
    department_id: ids.departmentId,
    branch_id: ids.branchId,
  }
  const staticAddress = {
    regionId: ids.regionId,
    districtId: ids.districtId,
    streetId: ids.streetId,
  }
  applyAddressFields(body, staticAddress)
  if (!staticAddress.regionId && !staticAddress.districtId && !staticAddress.streetId) {
    applyAddressFields(body, await hrBranchAddressIds(env, session, ids.branchId))
  }

  try {
    let data
    const post = (payload) => postEmployeeCreate(env, session, payload)
    try {
      data = await post(body)
    } catch (error) {
      if (!(error instanceof HrApiError)) throw error
      const retryBody = { ...body }
      let changed = false
      if (isRegionNotFoundError(error)) {
        delete retryBody.region_id
        delete retryBody.district_id
        delete retryBody.street_id
        changed = true
      }
      if (isHrPhonePatternError(error) && retryBody.employee_optional_phone_number !== 'null') {
        retryBody.employee_optional_phone_number = 'null'
        changed = true
      }
      if (!changed) throw error
      data = await post(retryBody)
    }
    const employeeId = extractEmployeeId(data)
    if (!employeeId) {
      console.error('HR create employee response', JSON.stringify(data).slice(0, 800))
      throw new Error('HR employee_id qaytmadi.')
    }
    return employeeId
  } catch (error) {
    if (!isPhoneDuplicateError(error)) throw error
    const existingId = await hrFindEmployeeId(env, session, loginName)
      || await hrFindEmployeeId(env, session, firstName)
    if (existingId) {
      await hrUpdateEmployeePhoto(env, session, existingId, fileUuid)
      return existingId
    }
    throw error
  }
}