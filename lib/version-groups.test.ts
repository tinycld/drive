import { describe, expect, it } from 'vitest'
import { groupByDay } from './version-groups'

const at = (id: string, day: number, hour: number) => ({
    id,
    created_at: new Date(2027, 0, day, hour).getTime(),
})

describe('groupByDay', () => {
    it('puts the versions of one day in one group, and names today and yesterday', () => {
        const rows = [at('d', 5, 9), at('c', 5, 1), at('b', 4, 23), at('a', 1, 12)]
        const groups = groupByDay(rows, new Date(2027, 0, 5, 12))
        expect(groups.map(group => group.versions.map(row => row.id))).toEqual([
            ['d', 'c'],
            ['b'],
            ['a'],
        ])
        expect(groups[0].label).toBe('Today')
        expect(groups[1].label).toBe('Yesterday')
        expect(groups[2].label).toContain('2027')
    })

    it('names yesterday by the calendar, also after a day of 25 hours', () => {
        const now = new Date(2026, 10, 1, 23, 30)
        const groups = groupByDay([{ created_at: new Date(2026, 9, 31, 12).getTime() }], now)
        expect(groups[0].label).toBe('Yesterday')
    })
})
