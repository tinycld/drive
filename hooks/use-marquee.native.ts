import type { ViewInstance } from 'react-native'
import type { Rect } from '../lib/marquee'

// The box that selects is for a mouse. A device has none, and its `HTMLElement` has no events
const NONE: { rect: Rect | null; containerRef: (view: ViewInstance | null) => void } = {
    rect: null,
    containerRef: () => {},
}

export function useMarquee(_listKey: string, _isEnabled: boolean) {
    return NONE
}
