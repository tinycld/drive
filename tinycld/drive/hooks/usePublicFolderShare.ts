import { useQuery } from '@tanstack/react-query'
import type { ShareLinkChild, ShareLinkChildrenResponse } from '@tinycld/app-generated/drive-api'
import { downloadFromUrl } from '@tinycld/core/file-viewer/file-url'
import { PB_SERVER_ADDR } from '@tinycld/core/lib/pocketbase'
import { QueryRefusal } from '@tinycld/core/lib/query-errors'
import { serverFetch } from '@tinycld/core/lib/server-fetch'
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'

async function fetchChildren(token: string, folder: string): Promise<ShareLinkChildrenResponse> {
    const query = folder ? `?folder=${encodeURIComponent(folder)}` : ''
    const resp = await serverFetch(
        `${PB_SERVER_ADDR}/api/drive/share-link/${token}/children${query}`
    )
    // A link revoked or a folder gone while the page is open is the visitor's
    // state, shown on the page and logged, not reported; any other failure is.
    if (resp.status === 404 || resp.status === 410) {
        const body = await resp.json().catch(() => ({}))
        throw new QueryRefusal(body.error ?? 'This folder cannot be opened')
    }
    if (!resp.ok) {
        throw new Error(`share link folder failed: HTTP ${resp.status}`)
    }
    const data: ShareLinkChildrenResponse = await resp.json()
    return {
        ...data,
        zip_url: absoluteUrl(data.zip_url),
        items: data.items.map(item => ({
            ...item,
            file_url: absoluteUrl(item.file_url),
            thumbnail_url: absoluteUrl(item.thumbnail_url),
        })),
    }
}

// The listing returns server paths; they are joined to the address this
// client talks to, which on native is not the page's own origin.
function absoluteUrl(path: string) {
    if (!path) return ''
    return `${PB_SERVER_ADDR}${path}`
}

function withParam(url: string, param: string) {
    return `${url}${url.includes('?') ? '&' : '?'}${param}`
}

/**
 * State and actions of the public page of a folder share link. The open
 * folder is in the URL (`?folder=`), so a reload or a copied URL keeps it;
 * the previewed file is local to the page.
 */
export function usePublicFolderShare(token: string) {
    const { folder = '' } = useLocalSearchParams<{ folder?: string }>()
    const [previewId, setPreviewId] = useState<string | null>(null)

    const query = useQuery({
        queryKey: ['drive-share-link-children', token, folder],
        queryFn: () => fetchChildren(token, folder),
        retry: false,
    })

    const items = query.data?.items ?? []
    const path = query.data?.path ?? []
    const folderName = path.at(-1)?.name ?? ''
    const previewItem = items.find(item => item.id === previewId) ?? null

    const openFolder = (id: string) => {
        setPreviewId(null)
        router.setParams({ folder: id })
    }

    const openItem = (item: ShareLinkChild) => {
        if (item.is_folder) {
            openFolder(item.id)
            return
        }
        setPreviewId(item.id)
    }

    const downloadItem = (item: ShareLinkChild) => {
        downloadFromUrl(withParam(item.file_url, 'inline=0'), item.name, item.mime_type)
    }

    const downloadAll = () => {
        if (!query.data) return
        downloadFromUrl(query.data.zip_url, `${folderName || 'folder'}.zip`, 'application/zip')
    }

    return {
        items,
        path,
        folderName,
        isLoading: query.isLoading,
        errorMessage: query.error?.message ?? '',
        previewItem,
        openFolder,
        openItem,
        downloadItem,
        downloadAll,
        closePreview: () => setPreviewId(null),
    }
}
