import type { ReactNode } from 'react'
import { View } from 'react-native'
import type { DropFolder } from '../../lib/dnd'
import { Receiving } from './Receiving'
import { useDropTarget } from './use-drop-target'

/** A folder of the sidebar or of the path that takes a drag. */
export function DropView({ folder, children }: { folder: DropFolder; children: ReactNode }) {
    const { ref, isReceiving } = useDropTarget(folder, { isRow: false })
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
