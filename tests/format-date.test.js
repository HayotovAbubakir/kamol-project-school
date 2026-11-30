import { describe, expect, it } from 'vitest'
import { setRuntimeLanguage } from '../src/i18n/runtime.js'
import { formatDate, formatDateTime, humanizeAttendanceNote, weekdayName, weekdayNameFromIso } from '../src/lib/utils.js'

describe('weekday names follow the app language, not Windows Intl', () => {
  it('uses Dushanba / Juma for Uzbek, not Mon / Fri', () => {
    setRuntimeLanguage('uz')
    expect(weekdayNameFromIso('2026-11-30')).toBe('Dushanba')
    expect(weekdayNameFromIso('2026-11-27')).toBe('Juma')
    expect(weekdayName(1)).toBe('Dushanba')
    expect(formatDate('2026-11-30')).toBe('30.11.2026')
  })

  it('switches weekday labels with the UI language', () => {
    setRuntimeLanguage('ru')
    expect(weekdayNameFromIso('2026-11-30')).toBe('Понедельник')
    setRuntimeLanguage('en')
    expect(weekdayNameFromIso('2026-11-30')).toBe('Monday')
    setRuntimeLanguage('uz')
  })
})

describe('formatDateTime', () => {
  it('puts the arrival clock before the date', () => {
    expect(formatDateTime('2026-11-30T08:12:00.000Z')).toBe('13:12 · 30.11.2026')
    expect(formatDateTime('2026-11-30')).toBe('30.11.2026')
  })

  it('shortens auto attendance notes', () => {
    expect(humanizeAttendanceNote('Darsdan juda erta keldi')).toBe('Erta keldi')
    expect(humanizeAttendanceNote('Dars tugagach keldi')).toBe('Darsdan keyin keldi')
  })
})
