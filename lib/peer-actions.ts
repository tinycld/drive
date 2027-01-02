// The actions that other packages give in the slot `drive.itemActions`. A package that fails is reported under its name,
// and drive goes on without it

import { type SlotEntry, slot } from 'ferrobase:packages'
import type { Db } from '@tinycld/core/client/lib/data'
import { log } from '@tinycld/core/client/lib/logger'
import { create } from '@tinycld/core/client/lib/store'
import type { DriveActionFile, DriveItemAction, DriveItemActions } from '../client/item-actions'
import { inTime } from './in-time'

/** The limit of the previews of core for an entry. */
const LOAD_LIMIT_MS = 10_000

export type PeerAction = DriveItemAction & { peer: string }

export const usePeerActionsStore = create<{
    actions: readonly PeerAction[]
    /** The packages that the person is known to have access to. */
    allowed: ReadonlySet<string>
}>()(() => ({ actions: [], allowed: new Set() }))

type Entry = SlotEntry<DriveItemActions>

export const peerEntries = (): readonly Entry[] => slot('drive.itemActions')

const report = (peer: string, error: unknown) =>
    log.error('core.slot', error, { slot: 'drive.itemActions', package: peer })

// `isApplicable` runs at each render, so a defect of it is reported one time
const reported = new Set<string>()

const guarded = (action: DriveItemAction, peer: string): PeerAction => {
    const { isApplicable } = action
    return {
        ...action,
        peer,
        isApplicable:
            isApplicable &&
            (file => {
                try {
                    return isApplicable(file)
                } catch (error) {
                    if (!reported.has(peer)) report(peer, error)
                    reported.add(peer)
                    return false
                }
            }),
    }
}

/** False: the action failed at once, and the caller goes on without it. */
export function runPeerAction(action: PeerAction, file: DriveActionFile, db: Db): boolean {
    try {
        const result: unknown = action.onPress(file, { db })
        if (result instanceof Promise) result.catch(error => report(action.peer, error))
        return true
    } catch (error) {
        report(action.peer, error)
        return false
    }
}

export const allowedActions = ({
    actions,
    allowed,
}: Pick<ReturnType<typeof usePeerActionsStore.getState>, 'actions' | 'allowed'>) =>
    actions.filter(action => allowed.has(action.peer))

export function setPeerAllowed(peer: string, isAllowed: boolean) {
    usePeerActionsStore.setState(state => {
        const allowed = new Set(state.allowed)
        if (isAllowed) allowed.add(peer)
        else allowed.delete(peer)
        return { allowed }
    })
}

const loaded = new Map<Entry, readonly PeerAction[]>()
let running: Promise<void> | null = null

async function take(entry: Entry) {
    try {
        const { default: actions } = await inTime(entry.load(), LOAD_LIMIT_MS)
        if (!Array.isArray(actions)) throw new Error('The default export of the entry is no list')
        loaded.set(
            entry,
            actions.map(action => guarded(action, entry.package))
        )
        // Each entry shows when it comes: a slow one does not hold the others. The order is that of the slot
        usePeerActionsStore.setState({
            actions: peerEntries().flatMap(each => loaded.get(each) ?? []),
        })
    } catch (error) {
        // The next call loads this one again
        report(entry.package, error)
    }
}

/** Loads the entries that are not there yet. It never rejects. */
export function loadPeerActions(): Promise<void> {
    running ??= Promise.all(
        peerEntries()
            .filter(entry => !loaded.has(entry))
            .map(take)
    )
        .then(() => undefined)
        .finally(() => {
            running = null
        })
    return running
}
