import { useDeferredValue } from 'react'
import type { DrivePage } from './use-drive-page'

// What the user chose. The screen shows a new choice at once
const choiceOf = ({ section, folder, typed, view }: DrivePage) =>
    [section, folder, typed, view.mode, view.sort.field, view.sort.direction].join('\n')

/**
 * The page of the screen. Each row that changes comes alone, and one answer can change many rows. The screen takes the
 * newest data in one render of low priority after them, not one render for each. A choice of the user does not wait:
 * the search field shows what is typed, and a new view is there in the same render.
 */
export function useCalmPage(live: DrivePage) {
    const calm = useDeferredValue(live)
    return choiceOf(calm) === choiceOf(live) ? calm : live
}
