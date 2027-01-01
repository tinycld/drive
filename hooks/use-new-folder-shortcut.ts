import {
    type Shortcut,
    useRegisterShortcuts,
    useShortcutScope,
} from '@tinycld/core/client/lib/shortcuts'
import { useMemo } from 'react'
import { useItemDialogStore } from '../stores/item-dialog-store'

/** ⇧F makes a folder where the page is. */
export function useNewFolderShortcut(folder: string | null, isEnabled: boolean) {
    const scope = useShortcutScope('list')
    const open = useItemDialogStore(s => s.open)
    const shortcuts = useMemo<Shortcut[]>(
        () =>
            isEnabled
                ? [
                      {
                          id: 'drive.list.newFolder',
                          keys: 'Shift+F',
                          scope: 'list',
                          group: 'Drive',
                          description: 'New folder',
                          run: () => open({ kind: 'new-folder', parent: folder }),
                      },
                  ]
                : [],
        [folder, isEnabled, open]
    )
    useRegisterShortcuts(shortcuts, scope)
}
