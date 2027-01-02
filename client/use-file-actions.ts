// Public: what the menu of an editor does with its file. The page mounts `CopyToFolderDialog` for the questions

import { usePackage } from '@ferrobase/client/react'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useToastStore } from '@tinycld/core/client/lib/stores/toast-store'
import type { Href } from 'one'
import { useItemRights } from '../hooks/use-drive-rights'
import { useItemActions } from '../hooks/use-item-actions'
import { useItemRecord } from '../hooks/use-item-record'
import { usePerson } from '../hooks/use-person'
import { actionItemOf } from '../lib/action-item'
import { folderHref, sectionHref } from '../lib/drive-hrefs'
import schema from '../schema'
import { useDetailsStore } from '../stores/details-store'
import { useFileActionStore } from '../stores/file-action-store'

/**
 * An action is there only with its flag true, so that no page shows one that the person cannot do. A flag is false while
 * the right is not known.
 */
type Gated<Can extends string, Name extends string, Run> =
    | (Record<Can, true> & Record<Name, Run>)
    | (Record<Can, false> & Partial<Record<Name, undefined>>)

export type FileActions = Gated<'canRename', 'rename', (name: string) => void> &
    // Asks for the folder, then copies
    Gated<'canCopy', 'makeCopy', (name: string) => void> &
    // A copy with the name of a template (`toTemplateName`). The page stays on its file
    Gated<'canExportAsTemplate', 'exportAsTemplate', (name: string) => void> &
    Gated<'canMoveToTrash', 'moveToTrash', () => void> &
    Gated<'canOpenDetails', 'openDetails', () => void>

export function useFileActions(
    itemId: string,
    { onTrashed }: { onTrashed?: () => void } = {}
): FileActions {
    const items = usePackage('drive').collection(schema.items)
    const { record } = useItemRecord(itemId)
    // A file that is shared on its own is in a folder that the person cannot read
    const { record: folder, isGone: isFolderHidden } = useItemRecord(record?.parent || null)
    const item = record ? actionItemOf(record) : null
    const rights = useItemRights(item)
    const owner = usePerson(record?.owner ?? '')
    const actions = useItemActions()
    const ask = useFileActionStore(s => s.ask)
    const rename = useMutation({
        mutationFn: (name: string) =>
            items.update(itemId, draft => {
                draft.name = name
            }),
    })

    const isListed = record !== undefined && !record.trashed_at
    const canEdit = isListed && rights.canEdit
    const canCopy = isListed && rights.canWrite && !record.is_folder
    const isPlaceKnown =
        record !== undefined && (!record.parent || folder !== undefined || isFolderHidden)

    const moveToTrash = () => {
        if (!item) return
        const treeOwned = new Set(rights.isTreeOwner ? [item.id] : [])
        if (actions.planOf([item], treeOwned).lost.length > 0) {
            ask({ kind: 'trash', itemId, onTrashed })
            return
        }
        actions.trashNow([item], { treeOwned, ownerName: owner?.name, onTrashed })
    }

    // The section in which the person finds the item
    const placeOf = (): string => {
        if (record?.trashed_at) return sectionHref('trash')
        if (folder) return folderHref(folder.id)
        return sectionHref(rights.isOwn ? 'files' : 'shared')
    }
    const openDetails = () => {
        // The trash of a person lists only the own items that went there by themselves
        if (record?.trashed_at && (!rights.isOwn || record.trashed_root)) {
            useToastStore.getState().addToast({
                title: 'This file is in the trash. You cannot open its details.',
                variant: 'error',
                duration: 8000,
            })
            return
        }
        useDetailsStore.getState().show(itemId)
        openPage(placeOf() as Href)
    }

    const copy = (name: string, isTemplate: boolean) =>
        ask({ kind: 'copy', itemId, name, isTemplate })

    return {
        ...gate('canRename', 'rename', canEdit, (name: string) => rename.mutate(name)),
        ...gate('canCopy', 'makeCopy', canCopy, (name: string) => copy(name, false)),
        ...gate('canExportAsTemplate', 'exportAsTemplate', canCopy, (name: string) =>
            copy(name, true)
        ),
        ...gate('canMoveToTrash', 'moveToTrash', canEdit, moveToTrash),
        ...gate('canOpenDetails', 'openDetails', isPlaceKnown, openDetails),
    }
}

function gate<Can extends string, Name extends string, Run>(
    can: Can,
    name: Name,
    isAllowed: boolean,
    run: Run
) {
    // The compiler does not follow a computed key
    return (isAllowed ? { [can]: true, [name]: run } : { [can]: false }) as Gated<Can, Name, Run>
}
