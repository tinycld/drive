// What other packages give in the slots `drive.itemActions` and `drive.documentKinds`, and who can use each package

import { slot } from 'ferrobase:packages'
import type { Db } from '@tinycld/core/client/lib/data'
import { create } from '@tinycld/core/client/lib/store'
import type { AccessLevel } from '@tinycld/core/client/lib/use-pkg-access'
import type { DriveDocumentKind } from '../client/document-kinds'
import type { DriveActionFile, DriveItemAction } from '../client/item-actions'
import { reportPeer, slotLoader } from './slot-loader'

export type PeerAction = DriveItemAction & { peer: string }
export type PeerKind = DriveDocumentKind & { peer: string }

export const usePeerActionsStore = create<{
    actions: readonly PeerAction[]
    kinds: readonly PeerKind[]
    /** The access of the person to a package. A package is not here while its access is not known. */
    levels: ReadonlyMap<string, AccessLevel>
    /** A load of the entries ended, also one where a package failed. */
    isLoaded: boolean
}>()(() => ({ actions: [], kinds: [], levels: new Map(), isLoaded: false }))

type State = ReturnType<typeof usePeerActionsStore.getState>

const actionEntries = () => slot('drive.itemActions')
const kindEntries = () => slot('drive.documentKinds')

/** The packages that give something to drive. */
export const peerNames = () => [
    ...new Set([...actionEntries(), ...kindEntries()].map(entry => entry.package)),
]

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
                    if (!reported.has(peer)) reportPeer('drive.itemActions', peer, error)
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
        if (result instanceof Promise) {
            result.catch(error => reportPeer('drive.itemActions', action.peer, error))
        }
        return true
    } catch (error) {
        reportPeer('drive.itemActions', action.peer, error)
        return false
    }
}

export const allowedActions = ({ actions, levels }: Pick<State, 'actions' | 'levels'>) =>
    actions.filter(action => (levels.get(action.peer) ?? 'none') !== 'none')

/** A new document is of use only to a person who can change it in its package. */
export const allowedKinds = ({ kinds, levels }: Pick<State, 'kinds' | 'levels'>) =>
    kinds.filter(kind => levels.get(kind.peer) === 'full')

export function setPeerLevel(peer: string, level: AccessLevel | undefined) {
    usePeerActionsStore.setState(state => {
        const levels = new Map(state.levels)
        if (level) levels.set(peer, level)
        else levels.delete(peer)
        return { levels }
    })
}

const loadActions = slotLoader({
    slot: 'drive.itemActions',
    entries: actionEntries,
    take: guarded,
    publish: actions => usePeerActionsStore.setState({ actions }),
})

const loadKinds = slotLoader({
    slot: 'drive.documentKinds',
    entries: kindEntries,
    take: (kind: DriveDocumentKind, peer): PeerKind => ({ ...kind, peer }),
    publish: kinds => usePeerActionsStore.setState({ kinds }),
})

/** Loads the entries that are not there yet. It never rejects. */
export async function loadPeers(): Promise<void> {
    await Promise.all([loadActions(), loadKinds()])
    usePeerActionsStore.setState({ isLoaded: true })
}
