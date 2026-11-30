import { describe, expect, it } from 'vitest'
import { extractFileUuid } from '../worker/hr-yordamchi/files.js'
import { extractEmployeeId, uniqueHrMainPhone } from '../worker/hr-yordamchi/employees.js'
import { decideHrFaceAction } from '../worker/hr-yordamchi/student-sync.js'

describe('HR helpers', () => {
  it('extractFileUuid', () => {
    expect(extractFileUuid({ file_id: '61cbedca-7bd5-4585-aaed-dcda2556efed' })).toBe('61cbedca-7bd5-4585-aaed-dcda2556efed')
    expect(extractFileUuid({ access_token: ['95072b77-e760-4c03-a8a6-8564b41b56a6'] })).toBe('95072b77-e760-4c03-a8a6-8564b41b56a6')
    expect(extractFileUuid({
      status: 201,
      message: 'File successfully saved',
      data: '4e63e89e-6272-4c15-9447-3850ea043d40',
    })).toBe('4e63e89e-6272-4c15-9447-3850ea043d40')
  })
  it('extractEmployeeId', () => {
    expect(extractEmployeeId({ employee_id: '9e702b0d-7080-4ae4-8eb0-0627aab599e6' })).toBe('9e702b0d-7080-4ae4-8eb0-0627aab599e6')
    expect(extractEmployeeId({ status: 201, data: '5415068d-0640-46db-9150-ad626f6eb23c' })).toBe('5415068d-0640-46db-9150-ad626f6eb23c')
  })
  it('replaces or deletes an existing HR face instead of keeping the first upload', () => {
    expect(decideHrFaceAction({ hrEmployeeId: 'emp-1', hasFrontPhoto: true })).toBe('update')
    expect(decideHrFaceAction({ hrEmployeeId: 'emp-1', hasFrontPhoto: false })).toBe('delete')
    expect(decideHrFaceAction({ hrEmployeeId: null, hasFrontPhoto: true })).toBe('create')
    expect(decideHrFaceAction({ hrEmployeeId: null, hasFrontPhoto: false })).toBe('wait_photo')
  })
  it('uniqueHrMainPhone', () => {
    const a = uniqueHrMainPhone('a1b2c3d4-e5f6-7890-abcd-ef1234567890')
    const b = uniqueHrMainPhone('a1b2c3d4-e5f6-7890-abcd-ef1234567890')
    expect(a).toBe(b)
    expect(a).toMatch(/^998\d{9}$/)
  })
})