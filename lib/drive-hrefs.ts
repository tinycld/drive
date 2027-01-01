import { openPage } from '@tinycld/core/client/lib/open-page'
import { packageHref } from '@tinycld/core/client/lib/org-routes'
import type { Href } from 'one'

export type Section = 'files' | 'recent' | 'starred' | 'shared' | 'trash'

export const SECTION_TITLES: Record<Section, string> = {
    files: 'My Files',
    recent: 'Recent',
    starred: 'Starred',
    shared: 'Shared with me',
    trash: 'Trash',
}

export function sectionHref(section: Section): string {
    const home = packageHref('drive') as string
    return section === 'files' ? home : `${home}/${section}`
}

export const folderHref = (id: string) => `${packageHref('drive') as string}/folder/${id}`

export const openSection = (section: Section) => openPage(sectionHref(section) as Href)

export const openFolder = (id: string) => openPage(folderHref(id) as Href)
