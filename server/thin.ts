// The work of the daily job of `retention.ts`. It is a pure module: from `ferrobase:server` it imports only types, so
// that a test can give it a db of its own.
import type { Db, Tx } from 'ferrobase:server'
import { mergeEditors, planRetention, type Removal } from '@tinycld/drive/shared/retention'

// Ferrobase gives this many rows in one read. The rows are small: a read takes only the fields of the choice
const ROWS_AT_ONCE = 500
const REMOVED_AT_ONCE = 200

/** The reads and writes of the job. `thinDb` makes it from the db of Ferrobase. */
export interface ThinDb {
    /**
     * A page of the automatic versions of before `before` with no label, in the order of their ids, after the id `after`.
     * A relation has no "greater than" in a filter, so the job cannot go from item to item.
     */
    oldVersions(after: string, before: number): Promise<{ id: string; item: string }[]>
    versionsOf(item: string): Promise<
        {
            id: string
            source: 'upload' | 'user' | 'auto'
            label?: string | null
            created_at: number
        }[]
    >
    /** `key` is the write key of the transaction in the job. */
    transaction(
        run: (tx: Pick<Tx, 'get' | 'update' | 'delete'>) => Promise<void>,
        key: string
    ): Promise<void>
}

export function thinDb(db: Db): ThinDb {
    return {
        oldVersions: (after, before) =>
            db.find('drive/versions', {
                where: {
                    id: { _gt: after },
                    source: { _eq: 'auto' },
                    label: { _is_null: true },
                    created_at: { _lt: before },
                },
                fields: ['item'] as const,
                orderBy: [{ field: 'id', direction: 'asc' }],
                limit: ROWS_AT_ONCE,
            }),
        async versionsOf(item) {
            const read = (after: string) =>
                db.find('drive/versions', {
                    where: { item: { _eq: item }, id: { _gt: after } },
                    fields: ['source', 'label', 'created_at'] as const,
                    orderBy: [{ field: 'id', direction: 'asc' }],
                    limit: ROWS_AT_ONCE,
                })
            const all = await read('')
            let page = all
            while (page.length === ROWS_AT_ONCE) {
                page = await read(String(page.at(-1)?.id))
                all.push(...page)
            }
            return all
        },
        async transaction(run, key) {
            await db.transaction(
                async tx => {
                    await run(tx)
                    return null
                },
                { key }
            )
        },
    }
}

/**
 * A write key of the ids of a page. A job that runs again can choose other pages than before, and a key by the order of
 * the writes would then give the stored answer of another page.
 */
async function keyOf(removals: readonly Removal[]) {
    const ids = await new Blob([removals.map(({ id }) => id).join()]).arrayBuffer()
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', ids))
    return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Removes the versions of one page of a plan, and gives their editors to the versions that stay. */
async function remove(db: ThinDb, removals: readonly Removal[]) {
    const key = await keyOf(removals)
    await db.transaction(async tx => {
        const editors = new Map<string, ReturnType<typeof mergeEditors>>()
        for (const { id, into } of removals) {
            // Read again: a person can give a label while the job runs
            const old = await tx.get('drive/versions', id, {
                fields: ['label', 'editors'] as const,
            })
            if (old === null || old.label) continue
            editors.set(into, mergeEditors(editors.get(into) ?? [], old.editors ?? []))
            await tx.delete('drive/versions', id)
        }
        for (const [id, gone] of editors) {
            const kept = await tx.get('drive/versions', id, { fields: ['editors'] as const })
            // A person deleted it
            if (kept === null) continue
            const all = mergeEditors(kept.editors ?? [], gone)
            await tx.update('drive/versions', id, { editors: all })
        }
    }, key)
}

const AUTO_STAYS_FOR = 7 * 24 * 60 * 60 * 1000

/**
 * Thins each item that has an old automatic version after the version `after`. It gives null at the end, or the place
 * where it stopped when `shouldStop` says so. An item that fails goes to `onFailure`, and the others go on.
 */
export async function thinAll(
    db: ThinDb,
    after: string,
    now: number,
    shouldStop: () => boolean,
    onFailure: (item: string, error: unknown) => void = () => undefined
): Promise<string | null> {
    const done = new Set<string>()
    let last = after
    for (;;) {
        const page = await db.oldVersions(last, now - AUTO_STAYS_FOR)
        if (page.length === 0) return null
        for (const { id, item } of page) {
            last = id
            if (done.has(item)) continue
            done.add(item)
            try {
                await thinItem(db, item, now)
            } catch (error) {
                onFailure(item, error)
            }
            if (shouldStop()) return last
        }
    }
}

async function thinItem(db: ThinDb, item: string, now: number) {
    const rows = (await db.versionsOf(item)).map(row => ({
        id: row.id,
        source: row.source,
        label: row.label ?? null,
        createdAt: row.created_at,
    }))
    const removals = planRetention(rows, now)
    for (let start = 0; start < removals.length; start += REMOVED_AT_ONCE) {
        await remove(db, removals.slice(start, start + REMOVED_AT_ONCE))
    }
}
