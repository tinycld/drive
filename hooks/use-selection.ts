import { useEffect } from 'react'
import { selectedOf, useSelectionStore } from '../stores/selection-store'
import type { DrivePage } from './use-drive-page'

export const listKeyOf = (page: Pick<DrivePage, 'section' | 'folder'>) =>
    `${page.section}:${page.folder ?? ''}`

/** The selected items of one page, in the order of the list. */
export function useSelection(page: DrivePage) {
    const listKey = listKeyOf(page)
    const ids = useSelectionStore(s => selectedOf(s, listKey))
    const focus = useSelectionStore(s => (s.listKey === listKey ? s.focus : null))
    const keep = useSelectionStore(s => s.keep)
    const shown = page.items.map(item => item.id).join()
    const { isLoading } = page

    useEffect(() => {
        if (!isLoading) keep(listKey, shown.split(','))
    }, [keep, listKey, shown, isLoading])

    const chosen = new Set(ids)
    return {
        listKey,
        items: page.items.filter(item => chosen.has(item.id)),
        focused: page.items.find(item => item.id === focus) ?? null,
    }
}

export type Selection = ReturnType<typeof useSelection>
