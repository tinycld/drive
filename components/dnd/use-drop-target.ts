import { useCallback, useEffect, useId, useRef } from 'react'
import type { ViewInstance } from 'react-native'
import type { DropFolder } from '../../lib/dnd'
import { useDragStore } from './drag-store'
import { useDropLayer } from './drop-layer'
import { targets } from './targets'

/** Makes a view a folder that takes a drag. Null makes none, such as for a file. */
export function useDropTarget(
    folder: DropFolder | null,
    options: { isRow: boolean; name: string }
) {
    const key = useId()
    const view = useRef<ViewInstance | null>(null)
    const latest = useRef({ folder, name: options.name })
    latest.current = { folder, name: options.name }
    const isOn = folder !== null
    const { isRow } = options
    const { isSeen, front } = useDropLayer()

    useEffect(() => {
        if (!isOn) return
        targets.set(key, {
            view: () => view.current,
            folder: () => latest.current.folder ?? { folder: null, above: [] },
            name: () => latest.current.name,
            isRow,
            isSeen,
            front,
        })
        return () => {
            targets.delete(key)
        }
    }, [key, isOn, isRow, isSeen, front])

    const ref = useCallback((node: ViewInstance | null) => {
        view.current = node
    }, [])

    return { ref, isReceiving: useDragStore(s => s.over === key) }
}
