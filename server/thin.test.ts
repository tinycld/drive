// The parts of the retention job that a test of the whole server cannot time: a label that comes during a run, and a
// run that stops. The db here holds only the rows of `drive/versions`, and it knows only the reads of `thin.ts`.
import { describe, expect, test } from 'vitest'
import { type ThinDb, thinAll } from './thin'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.parse('2030-06-15T12:00:00Z')
const OLD = Date.parse('2030-05-01T12:00:00Z')

interface Version {
    id: string
    item: string
    source: 'auto' | 'user'
    label: string | null
    created_at: number
    editors: { name: string }[]
}

const version = (id: string, item: string, createdAt: number): Version => ({
    id,
    item,
    source: 'auto',
    label: null,
    created_at: createdAt,
    editors: [{ name: id }],
})

/** Two old versions of one day for each item: `<item>1` goes, and `<item>2` stays. */
const twoOf = (item: string) => [
    version(`${item}1`, item, OLD - 1000),
    version(`${item}2`, item, OLD),
]

function fakeDb(rows: Version[], beforeTransaction: () => void = () => undefined) {
    const table = new Map(rows.map(row => [row.id, row]))
    const tx = {
        get: async (_: string, id: string) => table.get(id) ?? null,
        update: async (_: string, id: string, values: Partial<Version>) => {
            Object.assign(table.get(id) ?? {}, values)
        },
        delete: async (_: string, id: string) => {
            table.delete(id)
        },
    }
    const db = {
        async oldVersions(after: string, before: number) {
            return [...table.values()]
                .filter(row => row.source === 'auto' && row.label === null)
                .filter(row => row.created_at < before && row.id > after)
                .sort((a, b) => a.id.localeCompare(b.id))
        },
        async versionsOf(item: string) {
            return [...table.values()].filter(row => row.item === item)
        },
        async transaction(run: (handle: typeof tx) => Promise<void>) {
            beforeTransaction()
            await run(tx)
        },
    }
    const ids = () => [...table.keys()].sort()
    return { db: db as unknown as ThinDb, table, ids }
}

const never = () => false

describe('a run of the retention', () => {
    test('a label that comes during the run saves the version', async () => {
        const fake = fakeDb(twoOf('a'), () => {
            const first = fake.table.get('a1')
            if (first) first.label = 'Keep'
        })
        expect(await thinAll(fake.db, '', NOW, never)).toBeNull()
        expect(fake.ids()).toEqual(['a1', 'a2'])
        // The version stays, so its editors do not move
        expect(fake.table.get('a2')?.editors).toEqual([{ name: 'a2' }])
    })

    test('a run that stops goes on the next day', async () => {
        const fake = fakeDb([...twoOf('a'), ...twoOf('b'), ...twoOf('c')])
        const next = await thinAll(fake.db, '', NOW, () => true)
        expect(next).toBe('a1')
        expect(fake.ids()).toEqual(['a2', 'b1', 'b2', 'c1', 'c2'])
        // A day later, from the start: nothing is lost when the next job never came
        expect(await thinAll(fake.db, '', NOW + DAY, never)).toBeNull()
        expect(fake.ids()).toEqual(['a2', 'b2', 'c2'])
        expect(fake.table.get('c2')?.editors).toEqual([{ name: 'c2' }, { name: 'c1' }])
    })

    test('an item that fails does not stop the others', async () => {
        let runs = 0
        const fake = fakeDb([...twoOf('a'), ...twoOf('b')], () => {
            runs += 1
            if (runs === 1) throw new Error('storage')
        })
        const failed: string[] = []
        await thinAll(fake.db, '', NOW, never, item => failed.push(item))
        expect(failed).toEqual(['a'])
        expect(fake.ids()).toEqual(['a1', 'a2', 'b2'])
    })
})
