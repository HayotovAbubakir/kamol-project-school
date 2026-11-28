import { describe, expect, it } from 'vitest'
import { canMarkAttendance } from '../shared/role-permissions.js'

describe('canMarkAttendance', () => {
  it('scopes manual attendance by role', () => {
    expect(canMarkAttendance('owner')).toBe(true)
    expect(canMarkAttendance('reception')).toBe(true)
    expect(canMarkAttendance('teacher')).toBe(true)
    expect(canMarkAttendance('student')).toBe(false)
    expect(canMarkAttendance(null)).toBe(false)
  })
})