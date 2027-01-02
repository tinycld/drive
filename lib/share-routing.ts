// The addresses of the page of a link, and the place in the app of a person who has an own right

import { packagePublicHref } from '@tinycld/core/client/lib/org-routes'
import type { Href } from 'one'
import { Platform } from 'react-native'
import { folderHref, sectionHref } from './drive-hrefs'

interface SharePlace {
    /** A folder below the one of the link. */
    folder?: string
    /** The file in the preview. */
    file?: string
}

/**
 * The page of the link, at a place in its folder. A browser keeps a history entry for each address. A device keeps one
 * page for each path, and a query adds none: there the folder is in the path, so that "back" goes up one folder.
 */
export function sharePageHref(token: string, { folder, file }: SharePlace = {}): Href {
    const isInPath = Platform.OS !== 'web' && !!folder
    const params = new URLSearchParams()
    if (folder && !isInPath) params.set('folder', folder)
    if (file) params.set('file', file)
    const query = params.toString()
    const link = `${packagePublicHref('drive')}/share/${token}`
    const page = isInPath ? `${link}/folder/${folder}` : link
    return (query ? `${page}?${query}` : page) as Href
}

/**
 * The move of a person with an own right from the page of a link into the app: the path that the page has now, and the
 * page of the app, or null for none. A folder of the link is open at its folder in the app.
 */
export function memberMove(
    token: string,
    { folder, pathname, href }: { folder: string; pathname: string; href: string | null }
) {
    const link = `${packagePublicHref('drive')}/share/${token}`
    const inPath = `${link}/folder/${folder}`
    const isFolderLink = href?.startsWith(folderHref('')) === true
    return {
        from: folder && pathname === inPath ? inPath : link,
        to: folder && isFolderLink ? folderHref(folder) : href,
    }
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
