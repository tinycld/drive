import { useEffect, useState } from 'react'
import { Platform } from 'react-native'
import { releaseDrag } from './drag-controller'

/**
 * The name under which a row or a card holds a drag. On a device the events of a touch go to the view that got it: a row
 * that is removed (a change of the data, a page that closes), also in a running drag, gets no more of them, so its drag
 * can never drop and ends there. A browser gives them to the window, so there the drag goes on.
 */
export function useRowHold() {
    const [owner] = useState(() => ({}))
    useEffect(
        () => () => {
            if (Platform.OS !== 'web') releaseDrag(owner)
        },
        [owner]
    )
    return owner
}
