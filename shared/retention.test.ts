import { describe, expect, test } from 'vitest'
import { mergeEditors, planRetention, type RetentionRow } from './retention'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.parse('2030-06-15T12:00:00Z')

const row = (id: string, createdAt: number, values: Partial<RetentionRow> = {}): RetentionRow => ({
    id,
    source: 'auto',
    label: null,
    createdAt,
    ...values,
})
const at = (iso: string) => Date.parse(iso)
const removed = (rows: RetentionRow[], now = NOW) =>
    planRetention(rows, now).map(removal => removal.id)

describe('which versions stay', () => {
    test('a version of a person and a version with a label stay for good', () => {
        const old = at('2029-01-02T10:00:00Z')
        const rows = [
            row('newest', old + 3000),
            row('upload', old + 2000, { source: 'upload' }),
            row('user', old + 1000, { source: 'user' }),
            row('named', old, { label: 'Keep me' }),
        ]
        expect(removed(rows)).toEqual([])
    })

    test('all automatic versions of the last 7 days stay, also at the border', () => {
        const border = NOW - 7 * DAY
        const rows = [row('a', border + 1000), row('b', border)]
        expect(removed(rows)).toEqual([])
        // One millisecond older, and the two are on one day that is older than 7 days
        expect(removed(rows, NOW + 1001)).toEqual(['b'])
    })

    test('the newest of each day stays to 90 days', () => {
        const rows = [
            row('late', at('2030-05-01T18:00:00Z')),
            row('early', at('2030-05-01T08:00:00Z')),
            row('other-day', at('2030-04-30T23:59:59Z')),
        ]
        expect(removed(rows)).toEqual(['early'])
    })

    test('after 90 days, the newest of each week stays', () => {
        const border = NOW - 90 * DAY
        // 2030-03-17 is a Sunday, 2030-03-12 a Tuesday of the same week
        const rows = [row('sunday', border), row('tuesday', at('2030-03-12T10:00:00Z'))]
        expect(removed(rows)).toEqual([])
        expect(removed(rows, NOW + 1)).toEqual(['tuesday'])
    })

    test('a week goes over the change of the year', () => {
        // Monday 2029-12-31 and Tuesday 2030-01-01 are week 1 of 2030. Sunday 2029-12-30 is week 52 of 2029
        const rows = [
            row('tuesday', at('2030-01-01T10:00:00Z')),
            row('monday', at('2029-12-31T10:00:00Z')),
            row('sunday', at('2029-12-30T10:00:00Z')),
        ]
        expect(removed(rows)).toEqual(['monday'])
    })
})

describe('the editors of a deleted version', () => {
    test('they go to the next newer version that stays', () => {
        const rows = [
            row('old', at('2030-05-01T08:00:00Z')),
            row('kept', at('2030-05-01T18:00:00Z')),
            row('named', at('2030-05-01T09:00:00Z'), { label: 'x' }),
            row('middle', at('2030-05-01T10:00:00Z')),
        ]
        expect(planRetention(rows, NOW)).toEqual([
            { id: 'middle', into: 'kept' },
            { id: 'old', into: 'named' },
        ])
    })

    test('each editor is once in the list', () => {
        const ann = { user: '1', name: 'Ann' }
        const guest = { name: 'Gil' }
        expect(mergeEditors([ann], [guest, { user: '1', name: 'Ann B' }, guest])).toEqual([
            ann,
            guest,
        ])
    })
})
