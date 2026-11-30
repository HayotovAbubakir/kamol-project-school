import { describe, expect, it } from 'vitest'
import { getGroupMonthFinance, studentGroupFee, studentMonthlyFee } from '../src/lib/store.js'
import { monthFeeForStudent } from '../worker/fee-reminders.js'
import { parseNullableFee } from '../shared/fees.js'

const group = { id: 'g1', name: 'Starter01', monthlyFee: 1_200_000 }
const cheap = { id: 'g2', name: 'Kids', monthlyFee: 800_000 }

describe('parseNullableFee', () => {
  it('keeps zero as a personal fee and treats empty as group default', () => {
    expect(parseNullableFee(0)).toBe(0)
    expect(parseNullableFee(null)).toBeNull()
    expect(parseNullableFee('')).toBeNull()
    expect(parseNullableFee(900_000)).toBe(900_000)
  })
})

describe('studentMonthlyFee override', () => {
  it('uses the group price until a personal fee is set for that group', () => {
    const student = { groupIds: ['g1', 'g2'] }
    expect(studentMonthlyFee(student, [group, cheap])).toBe(2_000_000)
    expect(studentGroupFee({ groupFees: { g1: 900_000 } }, group)).toBe(900_000)
    expect(studentMonthlyFee({
      groupIds: ['g1', 'g2'],
      groupFees: { g1: 900_000 },
    }, [group, cheap])).toBe(1_700_000)
  })

  it('lets a student pay 0 for one group without changing the others', () => {
    const student = { groupIds: ['g1'], groupFees: { g1: 0 } }
    expect(studentMonthlyFee(student, [group])).toBe(0)
  })
})

describe('getGroupMonthFinance with personal fees', () => {
  it('expects the sum of each student fee, not group price times headcount', () => {
    const members = [
      { id: 'a', groupIds: ['g1'] },
      { id: 'b', groupIds: ['g1'], groupFees: { g1: 900_000 } },
    ]
    const finance = getGroupMonthFinance(group, members, [], [group], 11, 2026)
    expect(finance.expected).toBe(2_100_000)
    expect(finance.rows[1].due).toBe(900_000)
  })
})

describe('monthFeeForStudent override', () => {
  it('uses student_fee instead of the group price and history', () => {
    const fee = monthFeeForStudent({
      groups: [{ id: 'g1', name: 'Starter01', monthly_fee: 1_200_000, student_fee: 900_000 }],
      history: [{ group_id: 'g1', monthly_fee: 1_200_000, valid_from: '2026-01' }],
      payments: [],
      month: 11,
      year: 2026,
    })
    expect(fee).toMatchObject({ expected: 900_000, remaining: 900_000 })
  })
})
