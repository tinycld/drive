// The addresses of the page of a link, and the place in the app of a person who has an own right

import { packagePublicHref } from '@tinycld/core/client/lib/org-routes'
import type { Href } from 'one'
import { folderHref, sectionHref } from './drive-hrefs'

interface SharePlace {
    /** A folder below the one of the link. */
    folder?: string
    /** The file in the preview. */
    file?: string
}

/** The page of the link, at a place in its folder. */
export function sharePageHref(token: string, { folder, file }: SharePlace = {}): Href {
    const params = new URLSearchParams()
    if (folder) params.set('folder', folder)
    if (file) params.set('file', file)
    const query = params.toString()
    const page = `${packagePublicHref('drive')}/share/${token}`
    return (query ? `${page}?${query}` : page) as Href
}

interface OwnTarget {
    item: string
    isFolder: boolean
    role: string | null
}

/** A folder opens itself. A file opens in its preview, above the list that has it for this person. */
export function ownItemHref({ item, isFolder, role }: OwnTarget): string {
    if (isFolder) return folderHref(item)
    const list = sectionHref(role === 'owner' ? 'files' : 'shared')
    return `${list}?file=${item}&preview=1`
}
