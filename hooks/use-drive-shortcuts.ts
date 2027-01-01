import {
    type Shortcut,
    useRegisterShortcuts,
    useShortcutScope,
} from '@tinycld/core/client/lib/shortcuts'
import { useMemo, useRef } from 'react'
import { useDetailsStore } from '../stores/details-store'
import { useItemDialogStore } from '../stores/item-dialog-store'
import { useSelectionStore } from '../stores/selection-store'
import type { DrivePage } from './use-drive-page'
import type { Selection } from './use-selection'
import type { ActionName, SelectionAction } from './use-selection-actions'

interface Keys {
    page: DrivePage
    selection: Selection
    actions: SelectionAction[]
}

function step({ page, selection }: Keys, by: 1 | -1) {
    const at = page.items.findIndex(item => item.id === selection.focused?.id)
    const next = at === -1 ? 0 : Math.min(Math.max(at + by, 0), page.items.length - 1)
    const item = page.items[next]
    if (item) useSelectionStore.getState().setFocus(selection.listKey, item.id)
}

function openFocused({ page, selection }: Keys) {
    const item = selection.focused
    if (!item) return
    if (item.isFolder && !page.isTrash) page.open(item.id)
    else useDetailsStore.getState().show(item.id)
}

const run = ({ actions }: Keys, name: ActionName) =>
    actions.find(action => action.name === name)?.run()

/** The keys of a list of drive. A dialog and a field take the keys before these. */
export function useDriveShortcuts(keys: Keys) {
    const scope = useShortcutScope('list')
    const latest = useRef(keys)
    latest.current = keys

    const shortcuts = useMemo<Shortcut[]>(() => {
        const of = (
            id: string,
            combo: string,
            description: string,
            handler: (now: Keys) => void,
            when?: (now: Keys) => boolean
        ): Shortcut => ({
            id: `drive.list.${id}`,
            keys: combo,
            scope: 'list',
            group: 'Drive',
            description,
            run: () => handler(latest.current),
            when: when ? () => when(latest.current) : undefined,
        })
        const store = useSelectionStore.getState
        const hasSelection = (now: Keys) => now.selection.items.length > 0
        const trash = (now: Keys) => run(now, now.page.isTrash ? 'delete' : 'trash')
        return [
            of('next', 'j', 'Next item', now => step(now, 1)),
            of('prev', 'k', 'Previous item', now => step(now, -1)),
            of('open', 'Enter', 'Open item', openFocused, now => now.selection.focused !== null),
            of('select', 'x', 'Toggle selection', now => {
                const { focused, listKey } = now.selection
                if (focused) store().toggle(listKey, focused.id)
            }),
            of('all', '$mod+a', 'Select all', now => {
                const ids = now.page.items.map(item => item.id)
                store().set(now.selection.listKey, ids)
            }),
            of('clear', 'Escape', 'Clear the selection', () => store().clear(), hasSelection),
            of('rename', 'F2', 'Rename', now => run(now, 'rename')),
            of('trash', 'Delete', 'Move to trash, or delete from the trash', trash),
            of('trashBack', 'Backspace', 'Move to trash, or delete from the trash', trash),
            of(
                'newFolder',
                'Shift+F',
                'New folder',
                now =>
                    useItemDialogStore
                        .getState()
                        .open({ kind: 'new-folder', parent: now.page.folder }),
                now => now.page.canUpload
            ),
        ]
    }, [])

    useRegisterShortcuts(shortcuts, scope)
}
