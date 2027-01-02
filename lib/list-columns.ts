// A narrow list (a phone, or a window with a panel open) cannot have each column. The name and the buttons of a row
// always show. The room that is left goes to the date, then the size, then the owner
export const DATE_WIDTH = 104
export const SIZE_WIDTH = 76
export const ACTIONS_WIDTH = 72
const OWNER_MIN_WIDTH = 96
const NAME_MIN_WIDTH = 200
// The side padding of the list and of a row
const CHROME = 16 * 2 + 12 * 2

export interface ListColumns {
    owner: boolean
    date: boolean
    size: boolean
}

/** Null below the smallest width of the table: the list then shows cards. A width of 0 is not measured yet. */
export function listColumnsFor(width: number): ListColumns | null {
    if (width <= 0) return { owner: true, date: true, size: true }
    let room = width - CHROME - NAME_MIN_WIDTH - ACTIONS_WIDTH
    if (room < 0) return null
    const date = room >= DATE_WIDTH
    if (date) room -= DATE_WIDTH
    const size = date && room >= SIZE_WIDTH
    if (size) room -= SIZE_WIDTH
    return { owner: size && room >= OWNER_MIN_WIDTH, date, size }
}
