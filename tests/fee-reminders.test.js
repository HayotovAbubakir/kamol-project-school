import { describe, expect, it } from 'vitest'
import { monthFeeForStudent, sendFeeReminders } from '../worker/fee-reminders.js'

describe('monthFeeForStudent', () => {
  it('matches the website debtor math for unpaid group fees', () => {
    const fee = monthFeeForStudent({
      groups: [{ id: 'g1', name: 'Starter01', monthly_fee: 1_200_000 }],
      payments: [],
      month: 11,
      year: 2026,
    })
    expect(fee).toMatchObject({ expected: 1_200_000, paid: 0, remaining: 1_200_000 })
  })

  it('ignores voided payments and months before the student joined', () => {
    const unpaidVoid = monthFeeForStudent({
      groups: [{ id: 'g1', name: 'Starter01', monthly_fee: 1_200_000 }],
      payments: [{ amount: 1_200_000, month: 11, year: 2026, voided_at: '2026-11-02' }],
      month: 11,
      year: 2026,
    })
    expect(unpaidVoid.remaining).toBe(1_200_000)

    const futureJoin = monthFeeForStudent({
      groups: [{ id: 'g1', name: 'Starter01', monthly_fee: 1_200_000 }],
      payments: [],
      month: 11,
      year: 2026,
      joinedAt: '2026-12-01',
    })
    expect(futureJoin.remaining).toBe(0)
  })

  it('uses a per-student group fee when student_fee is set', () => {
    const fee = monthFeeForStudent({
      groups: [{ id: 'g1', name: 'Starter01', monthly_fee: 1_200_000, student_fee: 700_000 }],
      payments: [],
      month: 11,
      year: 2026,
    })
    expect(fee).toMatchObject({ expected: 700_000, remaining: 700_000 })
  })
})

describe('sendFeeReminders', () => {
  it('sends once per unpaid linked student and skips the next run', async () => {
    const sent = []
    const statements = new Map()
    const db = {
      prepare(sql) {
        return {
          bind(...args) {
            return {
              async all() {
                if (sql.includes('FROM telegram_links') && !sql.includes('INSERT')) {
                  if (statements.has('reminded')) return { results: [] }
                  return {
                    results: [{ chat_id: 7096048257, student_id: 'stu-1', name: 'Abubakir Hayotov', joined_at: '2026-01-01' }],
                  }
                }
                if (sql.includes('FROM group_students')) {
                  return { results: [{ student_id: 'stu-1', id: 'g1', name: 'Starter01', monthly_fee: 1_200_000 }] }
                }
                if (sql.includes('FROM group_fee_history')) return { results: [] }
                if (sql.includes('FROM payments')) return { results: [] }
                return { results: [] }
              },
              async run() {
                if (sql.includes('INSERT OR IGNORE INTO fee_reminders')) statements.set('reminded', args)
                return { success: true }
              },
            }
          },
        }
      },
    }
    const first = await sendFeeReminders({ DB: db }, {
      now: new Date('2026-11-28T12:00:00+05:00'),
      deliver: async (chatId, text) => {
        sent.push({ chatId, text })
        return true
      },
    })
    expect(first.sent).toBe(1)
    expect(sent[0].chatId).toBe(7096048257)
    expect(sent[0].text).toContain('Oylik to‘lov eslatmasi')
    expect(sent[0].text).toContain('1')
    const second = await sendFeeReminders({ DB: db }, {
      now: new Date('2026-11-28T12:01:00+05:00'),
      deliver: async (chatId, text) => {
        sent.push({ chatId, text })
        return true
      },
    })
    expect(second.sent).toBe(0)
    expect(sent).toHaveLength(1)
  })
})
