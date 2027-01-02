import { useDb } from '@tinycld/core/client/lib/data-context'
import { useCallback, useRef, useState } from 'react'
import type { ViewInstance } from 'react-native'
import { type Dropped, readDrop } from '../lib/dropped-entries'
import { showUploadFailure } from '../lib/upload-failure'

interface Options {
    isEnabled: boolean
    onDrop: (dropped: Dropped) => void
}

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false

/** Makes a `View` a target for files and folders from the computer of the user. */
export function useTreeDrop(options: Options) {
    const [isDragging, setIsDragging] = useState(false)
    const latest = useRef(options)
    latest.current = options
    const stop = useRef<(() => void) | null>(null)
    const db = useDb()
    const session = useRef(db)
    session.current = db

    // A ref and not an effect: the `View` can mount later than the component of the hook
    const dropRef = useCallback((view: ViewInstance | null) => {
        stop.current?.()
        stop.current = null
        const element: unknown = view
        if (!(element instanceof HTMLElement)) return

        const over = (event: DragEvent) => {
            if (!latest.current.isEnabled || !hasFiles(event)) return
            // With no stop here, the browser refuses the drop
            event.preventDefault()
            setIsDragging(true)
        }
        const leave = (event: DragEvent) => {
            // A move to a child also leaves. Only a move out of the element ends the drag
            const to = event.relatedTarget
            if (to instanceof Node && element.contains(to)) return
            setIsDragging(false)
        }
        const drop = (event: DragEvent) => {
            if (!latest.current.isEnabled || !hasFiles(event) || !event.dataTransfer) return
            event.preventDefault()
            setIsDragging(false)
            // The session of the drop: the next person must not see the failure of a read that they did not start
            const dropper = session.current
            readDrop(event.dataTransfer)
                .then(dropped => latest.current.onDrop(dropped))
                .catch(error => {
                    if (dropper?.isClosed) return
                    showUploadFailure('The dropped files could not be read', error)
                })
        }
        const handlers = { dragenter: over, dragover: over, dragleave: leave, drop }
        const names = Object.keys(handlers) as (keyof typeof handlers)[]
        for (const name of names) element.addEventListener(name, handlers[name])
        stop.current = () => {
            for (const name of names) element.removeEventListener(name, handlers[name])
        }
    }, [])

    return { isDragging: isDragging && options.isEnabled, dropRef }
}
