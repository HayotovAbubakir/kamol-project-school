import { hrFetchAuth } from './client.js'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function pickUuid(node, keys) {
  if (!node || typeof node !== 'object') return ''
  for (const key of keys) {
    const value = node[key]
    if (typeof value === 'string' && UUID_RE.test(value)) return value
  }
  return ''
}

function extractAddressFromBranch(branch) {
  if (!branch || typeof branch !== 'object') return { regionId: '', districtId: '', streetId: '' }
  const regions = [
    pickUuid(branch, ['region_id']),
    pickUuid(branch.address, ['region_id']),
    pickUuid(branch.address_info, ['region_id']),
  ]
  const districts = [
    pickUuid(branch, ['district_id']),
    pickUuid(branch.address, ['district_id']),
    pickUuid(branch.address_info, ['district_id']),
  ]
  const streets = [
    pickUuid(branch, ['street_id']),
    pickUuid(branch.address, ['street_id']),
    pickUuid(branch.address_info, ['street_id']),
  ]
  const stack = [branch]
  while (stack.length) {
    const node = stack.pop()
    if (!node || typeof node !== 'object') continue
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'string' && UUID_RE.test(value)) {
        if (/region/i.test(key) && !regions[0]) regions.unshift(value)
        if (/district/i.test(key) && !districts[0]) districts.unshift(value)
        if (/street/i.test(key) && !streets[0]) streets.unshift(value)
      } else if (value && typeof value === 'object') stack.push(value)
    }
  }
  return {
    regionId: regions.find(Boolean) || '',
    districtId: districts.find(Boolean) || '',
    streetId: streets.find(Boolean) || '',
  }
}

/** Filialdan region/district/street UUID (HR create uchun). */
export async function hrBranchAddressIds(env, session, branchId) {
  const id = String(branchId || '').trim()
  if (!id) return { regionId: '', districtId: '', streetId: '' }
  try {
    const byId = await hrFetchAuth(env, `/api/branches/${encodeURIComponent(id)}`, { method: 'GET' }, session)
    const branch = byId?.data ?? byId
    const fromOne = extractAddressFromBranch(branch)
    if (fromOne.regionId || fromOne.districtId || fromOne.streetId) return fromOne
  } catch (error) {
    console.error('HR branch by id failed', id, error instanceof Error ? error.message : 'unknown')
  }
  try {
    const list = await hrFetchAuth(env, '/api/branches?page=1&limit=50', { method: 'GET' }, session)
    const rows = Array.isArray(list?.data) ? list.data : []
    const match = rows.find((row) => row?.branch_id === id) || rows[0]
    return extractAddressFromBranch(match)
  } catch (error) {
    console.error('HR branches list failed', error instanceof Error ? error.message : 'unknown')
    return { regionId: '', districtId: '', streetId: '' }
  }
}