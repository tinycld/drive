import type { ReactNode } from 'react'
import { View } from 'react-native'
import type { DropFolder } from '../../lib/dnd'
import { Receiving } from './Receiving'
import { useDropTarget } from './use-drop-target'

/** A folder of the sidebar or of the path that takes a drag. */
export function DropView({
    folder,
    name,
    children,
}: {
    folder: DropFolder
    name: string
    children: ReactNode
}) {
    const { ref, isReceiving } = useDropTarget(folder, { isRow: false, name })
    return (
        <View
            ref={ref}
            className={`rounded-lg border ${isReceiving ? 'border-primary' : 'border-transparent'}`}
        >
            <Receiving isVisible={isReceiving} />
            {children}
        </View>
    )
}
