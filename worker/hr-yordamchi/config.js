/** HR integratsiyasi yoqilganmi (default: o'chiq — production xavfsizligi). */
export function hrIntegrationEnabled(env) {
  const raw = env?.HR_SYNC_ENABLED
  if (raw === true) return true
  if (raw === false) return false
  return String(raw || '').trim().toLowerCase() === 'true'
}

export function hrBaseUrl(env) {
  const base = String(env.HR_YORDAMCHI_API_BASE_URL || 'https://api.hyordamchi.uz').trim()
  return base.replace(/\/$/, '')
}

/** Fayl yuklash (presigned) — API emas, S3 gateway. */
export function hrFilesBaseUrl(env) {
  const base = String(env.HR_YORDAMCHI_FILES_BASE_URL || 'https://s3.nasiyasavdo.uz').trim()
  return base.replace(/\/$/, '')
}

export function hrUtcHeader(env) {
  return String(env.HR_YORDAMCHI_UTC || '+05:00').trim()
}

/** API sinov namunalaridan (docs/hr-yordamchi); env ustun keladi. */
const FALLBACK_IDS = {
  branchId: 'fd2559e9-d0dc-42be-a0f6-0d65fc5a9410',
  departmentId: '729de2bd-faa9-4191-aeb1-72c029c91fbf',
  roleId: 'cab735c2-652c-42ac-9141-378e379666ba',
  workshiftId: '4c6ebe14-d709-4162-b059-ee5fe264044e',
}

export function hrConfigIds(env) {
  return {
    branchId: env.HR_DEFAULT_BRANCH_ID || FALLBACK_IDS.branchId,
    departmentId: env.HR_DEFAULT_DEPARTMENT_ID || FALLBACK_IDS.departmentId,
    roleId: env.HR_DEFAULT_ROLE_ID || FALLBACK_IDS.roleId,
    workshiftId: env.HR_DEFAULT_WORKSHIFT_ID || FALLBACK_IDS.workshiftId,
    regionId: env.HR_DEFAULT_REGION_ID || '',
    districtId: env.HR_DEFAULT_DISTRICT_ID || '',
    streetId: env.HR_DEFAULT_STREET_ID || '',
  }
}