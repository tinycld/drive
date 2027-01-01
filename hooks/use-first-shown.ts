import { useRef, useState } from 'react'

interface Shown {
    viewableItems: readonly { index: number | null }[]
}

/** Tells `show` the place of the first row on the screen. The list takes one function for its life. */
export function useFirstShown(show: (index: number) => void) {
    const latest = useRef(show)
    latest.current = show
    const [onViewableItemsChanged] = useState(() => ({ viewableItems }: Shown) => {
        const first = viewableItems[0]?.index
        if (first != null) latest.current(first)
    })
    return onViewableItemsChanged
}
