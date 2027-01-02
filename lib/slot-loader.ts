// The lists that other packages give in a slot of drive. A package that fails is reported under its name, and drive
// goes on without it

import type { SlotEntry } from 'ferrobase:packages'
import { log } from '@tinycld/core/client/lib/logger'
import { inTime } from './in-time'

/** The limit of the previews of core for an entry. */
const LOAD_LIMIT_MS = 10_000

interface Options<T, R> {
    slot: string
    entries: () => readonly SlotEntry<readonly T[]>[]
    /** What drive keeps of one row of a package. */
    take: (row: T, peer: string) => R
    publish: (rows: readonly R[]) => void
}

export const reportPeer = (slot: string, peer: string, error: unknown) =>
    log.error('core.slot', error, { slot, package: peer })

/** The function loads the entries that are not there yet. It never rejects. */
export function slotLoader<T, R>({ slot, entries, take, publish }: Options<T, R>) {
    const loaded = new Map<SlotEntry<readonly T[]>, readonly R[]>()
    let running: Promise<void> | null = null

    const load = async (entry: SlotEntry<readonly T[]>) => {
        try {
            const { default: rows } = await inTime(entry.load(), LOAD_LIMIT_MS)
            if (!Array.isArray(rows)) throw new Error('The default export of the entry is no list')
            loaded.set(
                entry,
                rows.map(row => take(row, entry.package))
            )
            // Each entry shows when it comes: a slow one does not hold the others. The order is that of the slot
            publish(entries().flatMap(each => loaded.get(each) ?? []))
        } catch (error) {
            // The next call loads this one again
            reportPeer(slot, entry.package, error)
        }
    }

    return (): Promise<void> => {
        running ??= Promise.all(
            entries()
                .filter(entry => !loaded.has(entry))
                .map(load)
        )
            .then(() => undefined)
            .finally(() => {
                running = null
            })
        return running
    }
}
