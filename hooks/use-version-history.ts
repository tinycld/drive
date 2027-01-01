import type { Connection } from '@ferrobase/client'
import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useToastStore } from '@tinycld/core/client/lib/stores/toast-store'
import type { Rpc } from '../ferrobase-rpc'
import schema from '../schema'

const MOST_VERSIONS = 200

/** The versions of one file, newest first, and what a person who can write the file does with them. */
export function useVersionHistory(itemId: string) {
    const versions = usePackage('drive').collection(schema.versions)
    const connection = useFerrobase().connection as Connection<Rpc>
    const { data, isReady, isLoadingError, isCrashed } = useLiveQuery({
        queryKey: ['drive-versions', itemId],
        query: q =>
            q
                .from({ version: versions })
                .where(({ version }) => eq(version.item, itemId))
                .orderBy(({ version }) => version.number, 'desc')
                // One more, to know if there are more than the list shows
                .limit(MOST_VERSIONS + 1),
    })
    const rows = data ?? []

    const restore = useMutation({
        mutationFn: async (version: string) => {
            await connection.call('drive.restoreVersion', { item: itemId, version })
        },
        onSuccess: () =>
            useToastStore.getState().addToast({
                title: 'Version restored',
                variant: 'success',
                duration: 4000,
            }),
    })
    const rename = useMutation({
        mutationFn: ({ id, label }: { id: string; label: string }) =>
            versions.update(id, draft => {
                draft.label = label
            }),
    })

    return {
        versions: rows.slice(0, MOST_VERSIONS),
        isCut: rows.length > MOST_VERSIONS,
        isReady,
        isError: isLoadingError || isCrashed,
        restore,
        rename: (id: string, label: string) => rename.mutate({ id, label: label.trim() }),
    }
}

export type VersionRow = ReturnType<typeof useVersionHistory>['versions'][number]
