import { useEffect, useRef } from 'react'
import { Platform, type ViewInstance } from 'react-native'

/**
 * Gives the real focus to the row that the keys choose, so a screen reader says it and the page scrolls to it. A device
 * has no such keys.
 */
export function useRowFocus(isFocused: boolean) {
    const row = useRef<ViewInstance | null>(null)
    useEffect(() => {
        if (isFocused && Platform.OS === 'web') row.current?.focus()
    }, [isFocused])
    return row
}
