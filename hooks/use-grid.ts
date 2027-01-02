import { useState } from 'react'
import type { LayoutChangeEvent } from 'react-native'
import type { DriveItem } from './use-items'

const GAP = 12
const PADDING = 16

export type GridRow =
    | { kind: 'section'; title: 'Folders' | 'Files' }
    | { kind: 'card'; item: DriveItem }

const sectionOf = (title: 'Folders' | 'Files', items: DriveItem[]): GridRow[] =>
    items.length === 0
        ? []
        : [{ kind: 'section', title }, ...items.map(item => ({ kind: 'card' as const, item }))]

/** The cells of the grid, with a title for the folders and one for the files, and the number of its columns. */
export function useGrid(items: DriveItem[], smallestCard: number) {
    const [width, setWidth] = useState(0)
    const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)
    const columns = Math.max(2, Math.floor((width - PADDING * 2 + GAP) / (smallestCard + GAP)))
    const rows = [
        ...sectionOf(
            'Folders',
            items.filter(item => item.isFolder)
        ),
        ...sectionOf(
            'Files',
            items.filter(item => !item.isFolder)
        ),
    ]
    return { rows, columns, onLayout }
}
