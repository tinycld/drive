import { and, eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { useAuth } from '@tinycld/core/lib/auth'
import { mutation, useMutation } from '@tinycld/core/lib/mutations'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { useMyLiveQuery } from '@tinycld/core/lib/use-my-live-query'
import { router } from 'expo-router'
import { materialize } from 'pbtsdb'
import { newRecordId } from 'pbtsdb/core'
import { useCallback } from 'react'
import { useCopyDialogStore } from '../stores/copy-dialog-store'
import { useDriveUIStore } from '../stores/drive-ui-store'
import { buildDriveHref } from './useDriveNavigation'

export interface DriveItemFileActions {
    rename: (newName: string) => void
    makeCopy: (copyName: string) => void
    // Opens the same folder-picker copy flow as makeCopy, but force-
    // flushes the live room first and labels the dialog for templates.
    // `templateName` is the already-derived `.tmpl.*` name.
    exportAsTemplate: (templateName: string) => void
    moveToTrash: () => void
    openDriveDetails: () => void
}

interface UseDriveItemFileActionsParams {
    itemId: string
    // Called after the item is moved to trash. Packages pass their own
    // index route (e.g. orgHref('calc'), orgHref('text')) so the user
    // isn't left staring at the trashed item.
    onTrashed: () => void
}

// Self-contained wrappers around the drive_items collection for any
// "this row backs my package's document" workflow (calc workbooks,
// text documents, …). Mutations flow through pbtsdb directly; folder
// picking + duplication are delegated to the CopyToFolderDialog +
// useCopyDriveItem flow, which this hook opens via the shared
// useCopyDialogStore.
//
// `rename` writes the new name through pbtsdb. `moveToTrash` mirrors
// drive's `trashMutation` flow — writes a `trashed_at` timestamp onto
// a `drive_item_state` row keyed by (item, user), upserting if
// needed, then calls onTrashed so the caller can navigate away.
//
// `makeCopy` doesn't mutate immediately — it stashes the desired
// copy name plus the source item's current parent in the copy-dialog
// store, which CopyToFolderDialog reads to open the folder picker
// pre-selected at the source's folder. The picker fires the real
// useCopyDriveItem mutation when the user confirms.
export function useDriveItemFileActions(
    params: UseDriveItemFileActionsParams
): DriveItemFileActions {
    const { itemId, onTrashed } = params
    const [driveItemsCollection, driveItemStateCollection] = useStore(
        'drive_items',
        'drive_item_state'
    )
    const { user } = useAuth({ throwIfAnon: false })
    const userId = user?.id ?? ''
    const openCopyDialog = useCopyDialogStore(s => s.openCopyDialog)

    const { data: existingStateRows = [] } = useMyLiveQuery((query, { userId }) =>
        query
            .from({ state: driveItemStateCollection })
            .where(({ state }) => and(eq(state.item, itemId), eq(state.user, userId)))
    )
    const existingState = existingStateRows[0]

    const { data: itemRows = [] } = useLiveQuery({
        query: query =>
            query
                .from({ item: driveItemsCollection })
                .where(({ item }) => eq(item.id, itemId))
                .select(({ item }) => ({
                    parent: item.parent,
                    createdBy: item.created_by,
                    // Undefined when the user cannot read the parent folder:
                    // a file shared with them on its own.
                    parentFolder: materialize(
                        query
                            .from({ folder: driveItemsCollection })
                            .where(({ folder }) => eq(folder.id, item.parent))
                            .findOne()
                    ),
                })),
    })
    const sourceRow = itemRows[0]
    const sourceParentId = sourceRow?.parent ?? ''

    const renameMutation = useMutation({
        mutationFn: mutation(function* (newName: string) {
            yield driveItemsCollection.update(itemId, draft => {
                draft.name = newName
            })
        }),
    })

    const rename = useCallback(
        (newName: string) => renameMutation.mutate(newName),
        [renameMutation]
    )

    const makeCopy = useCallback(
        (copyName: string) => {
            openCopyDialog({ copyName, sourceParentId })
        },
        [openCopyDialog, sourceParentId]
    )

    const exportAsTemplate = useCallback(
        (templateName: string) => {
            openCopyDialog({
                copyName: templateName,
                sourceParentId,
                title: `Save template "${templateName}" to`,
                confirmLabel: 'Save template',
                // Stay on the current document after saving the template —
                // don't navigate into the freshly-created `.tmpl.*` file.
                skipNavigateOnDone: true,
            })
        },
        [openCopyDialog, sourceParentId]
    )

    const trashMutation = useMutation({
        mutationFn: mutation(function* () {
            const trashedAt = new Date().toISOString()
            if (existingState) {
                yield driveItemStateCollection.update(existingState.id, draft => {
                    draft.trashed_at = trashedAt
                })
            } else {
                yield driveItemStateCollection.insert({
                    id: newRecordId(),
                    item: itemId,
                    user: userId,
                    is_starred: false,
                    trashed_at: trashedAt,
                    last_viewed_at: '',
                })
            }
        }),
        onSuccess: onTrashed,
    })

    const moveToTrash = useCallback(() => trashMutation.mutate(), [trashMutation])

    // Drive's details panel shows the selected item when the panel is open,
    // both held in the drive UI store. The listing behind it is the item's own
    // folder when the user can read it, else Shared with me: a file shared on
    // its own sits in a folder (or another user's root) the user cannot open.
    // A `?item=` param would be read by nothing.
    const detailsHref = detailsListingHref({
        parentId: sourceParentId,
        canReadParent: !!sourceRow?.parentFolder,
        isOwnRootItem: !!sourceRow && !sourceParentId && sourceRow.createdBy === userId,
    })
    const openDriveDetails = useCallback(() => {
        // The drive layout opens the panel when it gains focus (see
        // requestedDetailsId): opened here, before the navigation, the panel
        // of a drive layout already mounted behind this screen would close
        // on the navigation that follows.
        useDriveUIStore.getState().requestDetails(itemId)
        router.push(detailsHref)
    }, [itemId, detailsHref])

    return { rename, makeCopy, exportAsTemplate, moveToTrash, openDriveDetails }
}

// The drive listing the details panel opens over: the item's folder, the
// user's own root for a root item they own, else Shared with me.
function detailsListingHref(where: {
    parentId: string
    canReadParent: boolean
    isOwnRootItem: boolean
}) {
    if (where.parentId && where.canReadParent) return buildDriveHref({ folderId: where.parentId })
    if (where.isOwnRootItem) return buildDriveHref()
    return buildDriveHref({ section: 'shared-with-me' })
}
