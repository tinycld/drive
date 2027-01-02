// The downloads of the page of a folder, and the addresses of its files. The server counts a download at the press

import { PublicShareError } from '@tinycld/core/client/components/public-share/types'
import { downloadFromUrl } from '@tinycld/core/client/file-viewer/download'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { getResolvedAddress } from '@tinycld/core/client/lib/server-address'
import { batchShareAddresses } from '@tinycld/core/client/lib/share-addresses'
import { useState } from 'react'
import {
    addressesSchema,
    fileUrlSchema,
    readShared,
    type SharedFolderRef,
    type SharedItem,
    type ShareRequest,
    zipUrlSchema,
} from '../lib/share-api'
import { forUser, RefusedWithText } from '../lib/share-texts'

/** The server gives a path, because it does not know the address that this client uses. */
export const fullUrl = (path: string) => `${getResolvedAddress() ?? ''}${path}`

export function useSharedDownloads(request: ShareRequest, onRefused: () => void) {
    const asked = async <T>(answer: () => Promise<T>) => {
        try {
            return await answer()
        } catch (error) {
            if (!(error instanceof PublicShareError)) throw error
            // The page then shows what happened
            onRefused()
            throw new RefusedWithText('This link does not open it any more.')
        }
    }
    const address = async (answer: () => Promise<string>) => fullUrl(await forUser(asked(answer)))
    const addressesOf = (records: string[], isPreview?: boolean) =>
        asked(() => readShared(request, 'addresses', addressesSchema, { records, isPreview }))

    // The files whose address ends ask together
    const [renew] = useState(() =>
        batchShareAddresses(async records => {
            const urls = await addressesOf(records)
            return urls.map(url => (url ? fullUrl(url) : null))
        })
    )
    // The first address of a preview. Not in the batch, which tells no reason of a failure
    const open = async (record: string) => {
        const [url] = await addressesOf([record], true)
        if (!url) throw new RefusedWithText('This file is not in the folder any more.')
        return fullUrl(url)
    }

    // `downloadFromUrl` shows a failure itself and never rejects
    const file = useMutation({
        mutationFn: async (item: SharedItem) => {
            const ask = async () =>
                (await readShared(request, 'download', fileUrlSchema, { record: item.id })).fileUrl
            await downloadFromUrl(() => address(ask), item.name, item.mimeType)
        },
    })
    const zip = useMutation({
        mutationFn: async (folder: SharedFolderRef) => {
            const ask = async () =>
                (await readShared(request, 'zip', zipUrlSchema, { folder: folder.id })).url
            await downloadFromUrl(() => address(ask), `${folder.name}.zip`, 'application/zip')
        },
    })

    return {
        open,
        renew,
        downloadFile: (item: SharedItem) => file.mutateAsync(item),
        downloadFolder: (folder: SharedFolderRef) => zip.mutate(folder),
        isZipping: zip.isPending,
    }
}

export type SharedDownloads = ReturnType<typeof useSharedDownloads>
