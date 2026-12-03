import { describe, expect, it } from 'vitest'
import { extractFileUuid } from '../worker/hr-yordamchi/files.js'
import { extractEmployeeId, hrContactPhone, isHrPhonePatternError, studentIdFromHrDescription, uniqueHrMainPhone } from '../worker/hr-yordamchi/employees.js'
import { appliedStudentIdFromIngestResult, decideHrFaceAction, orphanHrEmployeeIds } from '../worker/hr-yordamchi/student-sync.js'
import { shouldRetryIngestResult } from '../worker/hr-yordamchi/monitoring.js'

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
  it('deletes HR faces that belonged to a student removed from the site', () => {
    const deletedStudent = '8f98293f-ab95-44d8-aeff-d1530f498a4b'
    const liveStudent = 'e9407126-16e7-4a6b-821b-bbb2e6f40e59'
    expect(studentIdFromHrDescription(`Kamol School student ${deletedStudent}`)).toBe(deletedStudent)
    expect(appliedStudentIdFromIngestResult(`${deletedStudent}:present`)).toBe(deletedStudent)
    expect(orphanHrEmployeeIds({
      ingestRows: [
        { employee_id: '411b6e54-192c-44d8-a8ac-4a46cb01d615', result: `${deletedStudent}:present` },
        { employee_id: '9e702b0d-7080-4ae4-8eb0-0627aab599e6', result: 'unknown_employee' },
        { employee_id: 'live-emp', result: `${liveStudent}:present` },
      ],
      liveStudentIds: new Set([liveStudent]),
      liveEmployeeIds: new Set(['live-emp']),
    })).toEqual(['411b6e54-192c-44d8-a8ac-4a46cb01d615'])
  })
  it('uniqueHrMainPhone', () => {
    const a = uniqueHrMainPhone('a1b2c3d4-e5f6-7890-abcd-ef1234567890')
    const b = uniqueHrMainPhone('a1b2c3d4-e5f6-7890-abcd-ef1234567890')
    expect(a).toBe(b)
    expect(a).toMatch(/^99890\d{7}$/)
    expect(hrContactPhone('+998 97 123 45 67')).toBe('998971234567')
    expect(hrContactPhone('+998 33 111 22 33')).toBe('998331112233')
    expect(hrContactPhone('+998 88 700 00 01')).toBe('998887000001')
    expect(hrContactPhone('')).toBe('null')
    expect(isHrPhonePatternError({ message: 'employee_optional_phone_number: Value does not match the required pattern' })).toBe(true)
  })
  it('does not reprocess unknown_employee ingest rows every minute', () => {
    expect(shouldRetryIngestResult('unknown_employee', new Date().toISOString())).toBe(false)
    expect(shouldRetryIngestResult('no_lesson', new Date().toISOString())).toBe(false)
    expect(shouldRetryIngestResult('no_lesson', new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString())).toBe(true)
  })
})