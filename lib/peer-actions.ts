// The actions that other packages give in the slot `drive.itemActions`

import { type SlotEntry, slot } from 'ferrobase:packages'
import { log } from '@tinycld/core/client/lib/logger'
import { create } from '@tinycld/core/client/lib/store'
import type { DriveItemAction, DriveItemActions } from '../client/item-actions'

export const usePeerActionsStore = create<{ actions: DriveItemActions }>()(() => ({ actions: [] }))

type Entry = SlotEntry<DriveItemActions>

const loaded = new Map<Entry, readonly DriveItemAction[]>()
let running: Promise<DriveItemActions> | null = null

async function take(entry: Entry) {
    try {
        const { default: actions } = await entry.load()
        if (!Array.isArray(actions)) throw new Error('The default export of the entry is no list')
        loaded.set(entry, actions)
    } catch (error) {
        // The other packages keep their actions, and the next call loads this one again
        log.error('core.slot', error, { slot: entry.slot, package: entry.package })
    }
}

async function loadMissing() {
    const entries: readonly Entry[] = slot('drive.itemActions')
    await Promise.all(entries.filter(entry => !loaded.has(entry)).map(take))
    // The order of the slot, and not that of the answers
    const actions = entries.flatMap(entry => loaded.get(entry) ?? [])
    usePeerActionsStore.setState({ actions })
    return actions
}

/** Loads the entries that are not there yet. It never rejects. */
export function loadPeerActions(): Promise<DriveItemActions> {
    running ??= loadMissing().finally(() => {
        running = null
    })
    return running
}
