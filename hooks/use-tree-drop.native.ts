import type { ViewInstance } from 'react-native'
import type { Dropped } from '../lib/dropped-entries'

interface Options {
    isEnabled: boolean
    onDrop: (dropped: Dropped) => void
}

// A phone has no drop from the computer. The button "Upload" does the same
export function useTreeDrop(_options: Options) {
    return { isDragging: false, dropRef: (_view: ViewInstance | null) => {} }
}
