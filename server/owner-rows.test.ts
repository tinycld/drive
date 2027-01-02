// `hasOwnerRows` has two forms: from the rows of the person up, and from the folder down. Both run here on the same trees
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, test } from 'vitest'
import { hasOwnerRows } from './owner-rows'

interface Item {
    id: string
    parent?: string
    attachedTo?: string
    isTrashed?: boolean
    hasRow?: boolean
}

/** The two tables with the columns and the indexes that the walks read. */
function treeOf(items: readonly Item[]) {
    const db = new DatabaseSync(':memory:')
    db.exec(`
        CREATE TABLE drive_items (id TEXT PRIMARY KEY, parent TEXT, attached_to TEXT, name TEXT, trashed_at INTEGER);
        CREATE INDEX "ix_drive_items:parent,name" ON drive_items (parent, name);
        CREATE INDEX "ix_drive_items:attached_to" ON drive_items (attached_to);
        CREATE TABLE drive_access (id TEXT PRIMARY KEY, item TEXT, share TEXT, user TEXT);
        CREATE INDEX "ix_drive_access:user,share" ON drive_access (user, share);
        CREATE UNIQUE INDEX "ix_drive_access:item,share" ON drive_access (item, share);
    `)
    const item = db.prepare('INSERT INTO drive_items VALUES (?, ?, ?, ?, ?)')
    const row = db.prepare('INSERT INTO drive_access VALUES (?, ?, NULL, ?)')
    for (const { id, parent, attachedTo, isTrashed, hasRow } of items) {
        item.run(id, parent ?? null, attachedTo ?? '', id, isTrashed ? 1 : null)
        if (hasRow) row.run(`row ${id}`, id, 'alice')
    }
    return {
        sql: async <T>(text: TemplateStringsArray, ...values: (string | number)[]) =>
            db.prepare(text.join('?')).all(...values) as T[],
    }
}

// The item above an item is its document when it has one, else its folder
const above = (item: Item) => item.attachedTo ?? item.parent

function expected(items: readonly Item[], top: string, attachedToo: boolean) {
    const byId = new Map(items.map(item => [item.id, item]))
    return items.some(item => {
        if (!item.hasRow || (!attachedToo && item.attachedTo)) return false
        for (let at: Item | undefined = item; at; at = byId.get(above(at) ?? '')) {
            if (at.id === top) return true
        }
        return false
    })
}

async function compare(items: readonly Item[]) {
    const db = treeOf(items)
    const wrong: string[] = []
    for (const { id: top } of items) {
        for (const attachedToo of [true, false]) {
            const answer = expected(items, top, attachedToo)
            for (const [form, few] of [
                ['up', 1_000_000],
                ['down', 0],
            ] as const) {
                const got = await hasOwnerRows(db, 'alice', top, { attachedToo, few })
                if (got !== answer) wrong.push(`${form} ${top} attachedToo=${attachedToo}: ${got}`)
            }
        }
    }
    return wrong
}

/** Pseudo-random numbers that a seed repeats. */
function numbers(seed: number) {
    let state = seed
    return (below: number) => {
        state = (state * 48_271) % 2_147_483_647
        return state % below
    }
}

function randomTree(seed: number) {
    const below = numbers(seed)
    const items: Item[] = []
    for (let at = 0; at < 14; at += 1) {
        const pick = () => (at === 0 || below(6) === 0 ? undefined : items[below(at)]?.id)
        items.push({
            id: `i${at}`,
            parent: pick(),
            attachedTo: below(3) === 0 ? pick() : undefined,
            isTrashed: below(5) === 0,
            hasRow: below(5) === 0,
        })
    }
    return items
}

describe('both forms of hasOwnerRows', () => {
    test.each<[string, Item[]]>([
        [
            'an attached folder with items below',
            [
                { id: 'top' },
                { id: 'doc', parent: 'top' },
                { id: 'attached', attachedTo: 'doc' },
                { id: 'theirs', parent: 'attached', hasRow: true },
            ],
        ],
        [
            'an item with its folder in the tree and its document outside',
            [
                { id: 'top' },
                { id: 'doc' },
                { id: 'image', parent: 'top', attachedTo: 'doc', hasRow: true },
                { id: 'below', parent: 'image', hasRow: true },
            ],
        ],
        [
            'items in the trash',
            [
                { id: 'top' },
                { id: 'gone', parent: 'top', isTrashed: true },
                { id: 'theirs', parent: 'gone', isTrashed: true, hasRow: true },
            ],
        ],
    ])('answer the same for %s', async (_name, items) => {
        expect(await compare(items)).toEqual([])
    })

    test('answer the same for 200 random trees', async () => {
        const wrong: string[] = []
        for (let seed = 1; seed <= 200; seed += 1) {
            for (const found of await compare(randomTree(seed)))
                wrong.push(`seed ${seed}: ${found}`)
        }
        expect(wrong).toEqual([])
    })
})
