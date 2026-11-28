import { describe, expect, it } from 'vitest'
import { canOpenMiniPage } from '../src/miniapp/role-scope.js'

describe('miniapp role-scope', () => {
  it('student cannot open staff pages', () => {
    expect(canOpenMiniPage('student', 'groups')).toBe(false)
    expect(canOpenMiniPage('student', 'management')).toBe(false)
    expect(canOpenMiniPage('student', 'finance')).toBe(false)
    expect(canOpenMiniPage('student', 'homework')).toBe(true)
    expect(canOpenMiniPage('student', 'attendance')).toBe(true)
  })
  it('teacher sees own groups only in navigation', () => {
    expect(canOpenMiniPage('teacher', 'groups')).toBe(true)
    expect(canOpenMiniPage('teacher', 'finance')).toBe(false)
  })
})