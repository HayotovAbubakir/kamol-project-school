import { describe, expect, it } from 'vitest'
import { laterWeeklyChangeIds } from '../shared/schedule.js'

describe('laterWeeklyChangeIds', () => {
  it('includes later same-day teacher replacements so undo can clear them', () => {
    const change = {
      id: 'change-1',
      group_id: 'g1',
      created_at: '2026-11-26T17:00:00.000Z',
    }
    const versions = [
      {
        id: 'v1', group_id: 'g1', change_id: 'change-1',
        valid_from: '2026-11-26', created_at: '2026-11-26T17:00:00.000Z',
      },
      {
        id: 'v2', group_id: 'g1', change_id: 'change-2',
        valid_from: '2026-11-26', created_at: '2026-11-26T17:01:00.000Z',
      },
      {
        id: 'v3', group_id: 'g1', change_id: 'change-3',
        valid_from: '2026-11-27', created_at: '2026-11-26T17:02:00.000Z',
      },
    ]
    expect(laterWeeklyChangeIds(versions, change).sort()).toEqual(['change-2', 'change-3'])
  })
})
