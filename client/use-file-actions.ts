// Public: what the menu of an editor does with its file. The page mounts `CopyToFolderDialog` for the questions

import { usePackage } from '@ferrobase/client/react'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { openPage } from '@tinycld/core/client/lib/open-page'
import type { Href } from 'one'
import { useItemActions } from '../hooks/use-item-actions'
import { useItemRecord } from '../hooks/use-item-record'
import { actionItemOf } from '../lib/action-item'
import { folderHref, sectionHref } from '../lib/drive-hrefs'
import schema from '../schema'
import { useDetailsStore } from '../stores/details-store'
import { useFileActionStore } from '../stores/file-action-store'

export function useFileActions(itemId: string, { onTrashed }: { onTrashed?: () => void } = {}) {
    const items = usePackage('drive').collection(schema.items)
    const { record } = useItemRecord(itemId)
    // A file that is shared on its own is in a folder that the person cannot read
    const { record: folder } = useItemRecord(record?.parent || null)
    const actions = useItemActions()
    const ask = useFileActionStore(s => s.ask)
    const rename = useMutation({
        mutationFn: (name: string) =>
            items.update(itemId, draft => {
                draft.name = name
            }),
    })

    const moveToTrash = () => {
        if (!record) return
        const item = actionItemOf(record)
        const treeOwned = new Set<string>()
        if (actions.planOf([item], treeOwned).lost.length > 0) {
            ask({ kind: 'trash', itemId, onTrashed })
            return
        }
        actions.trashNow([item], { treeOwned, onTrashed })
    }

    const openDetails = () => {
        useDetailsStore.getState().show(itemId)
        const section = record && !record.parent ? 'files' : 'shared'
        openPage((folder ? folderHref(folder.id) : sectionHref(section)) as Href)
    }

    return {
        rename: (name: string) => rename.mutate(name),
        /** Asks for the folder, then copies. */
        makeCopy: (name: string) => ask({ kind: 'copy', itemId, name, isTemplate: false }),
        /** A copy with the name of a template (`toTemplateName`). The page stays on its file. */
        exportAsTemplate: (name: string) => ask({ kind: 'copy', itemId, name, isTemplate: true }),
        moveToTrash,
        openDetails,
    }
}
