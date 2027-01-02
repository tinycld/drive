import { useMemo, useRef } from 'react'
import type { DrivePage } from './use-drive-page'

/**
 * What the rows and cards of a page have in common. The page object is new in each render, and a live list renders the
 * page for each change of each row. A row is drawn again only when its props change, so it takes this in place of the
 * page: the values change seldom, and the functions read the page of the time of the press.
 */
export function useRowList(page: DrivePage) {
    const latest = useRef(page)
    latest.current = page
    const { section, folder, isTrash, canWrite, isGuest, userId, hasSidePanel } = page
    const viewMode = page.view.mode
    // The contents as text: the sets and lists themselves are new in each render
    const above = page.crumbs.map(crumb => crumb.id).join()
    const fixed = [...page.fixed].join()
    const unstarrable = [...page.unstarrable].join()
    return useMemo(
        () => ({
            section,
            folder,
            isTrash,
            canWrite,
            isGuest,
            userId,
            hasSidePanel,
            viewMode,
            above: split(above),
            /** The items of other people that the user cannot change */
            fixed: new Set(split(fixed)),
            unstarrable: new Set(split(unstarrable)),
            open: (id: string) => latest.current.open(id),
            toggleStar: (id: string) => latest.current.toggleStar(id),
            items: () => latest.current.items,
            treeOwned: () => latest.current.treeOwned,
        }),
        [
            section,
            folder,
            isTrash,
            canWrite,
            isGuest,
            userId,
            hasSidePanel,
            viewMode,
            above,
            fixed,
            unstarrable,
        ]
    )
}

const split = (text: string) => (text ? text.split(',') : [])

export type RowList = ReturnType<typeof useRowList>

/** The shared and the starred rows of a page. It is the same object until one of the two sets changes. */
export function useMarkSets(page: DrivePage) {
    const shared = [...page.marks.shared].join()
    const starred = [...page.marks.stateByItem]
        .filter(([, state]) => state.is_starred)
        .map(([id]) => id)
        .join()
    return useMemo(
        () => ({ shared: new Set(split(shared)), starred: new Set(split(starred)) }),
        [shared, starred]
    )
}

/** The marks of one row, as the values that a row takes. */
export const marksOf = (marks: ReturnType<typeof useMarkSets>, id: string) => ({
    isShared: marks.shared.has(id),
    isStarred: marks.starred.has(id),
})
