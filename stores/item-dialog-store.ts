import { create } from '@tinycld/core/client/lib/store'
import { resetOnUserChange } from '@tinycld/core/client/lib/store-reset'
import type { ActionItem } from '../lib/action-item'
import type { PeerKind } from '../lib/peer-actions'

export type ItemDialog =
    | { kind: 'new-folder'; parent: string | null }
    | { kind: 'template'; documentKind: PeerKind; parent: string | null }
    | { kind: 'rename'; item: ActionItem }
    | { kind: 'share'; item: ActionItem }
    | { kind: 'move' | 'copy' | 'restore' | 'delete'; items: ActionItem[] }
    | { kind: 'leave'; items: ActionItem[]; shareIds: string[] }
    | { kind: 'trash'; items: ActionItem[]; treeOwned: string[]; ownerName?: string }

interface ItemDialogState {
    dialog: ItemDialog | null
    /** A new key for each open: a form then starts from the item */
    opened: number
    open: (dialog: ItemDialog) => void
    close: () => void
}

export const useItemDialogStore = create<ItemDialogState>()(set => ({
    dialog: null,
    opened: 0,
    open: dialog => set(state => ({ dialog, opened: state.opened + 1 })),
    close: () => set({ dialog: null }),
}))

resetOnUserChange(useItemDialogStore)
