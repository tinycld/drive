import { useCallback, useEffect, useId, useRef } from 'react'
import type { ViewInstance } from 'react-native'
import type { DropFolder } from '../../lib/dnd'
import { useDragStore } from './drag-store'
import { targets } from './targets'

/** Makes a view a folder that takes a drag. Null makes none, such as for a file. */
export function useDropTarget(folder: DropFolder | null, options: { isRow: boolean }) {
    const key = useId()
    const view = useRef<ViewInstance | null>(null)
    const latest = useRef(folder)
    latest.current = folder
    const isOn = folder !== null
    const { isRow } = options

    useEffect(() => {
        if (!isOn) return
        targets.set(key, {
            view: () => view.current,
            folder: () => latest.current ?? { folder: null, above: [] },
            isRow,
        })
        return () => {
            targets.delete(key)
        }
    }, [key, isOn, isRow])

    const ref = useCallback((node: ViewInstance | null) => {
        view.current = node
    }, [])

    return { ref, isReceiving: useDragStore(s => s.over === key) }
}
