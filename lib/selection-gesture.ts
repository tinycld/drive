/** What a press and a click of a row do to the selection. */
export interface Modifiers {
    /** ⌘ or Ctrl. */
    meta: boolean
    shift: boolean
}

/**
 * The press-down selects at once. A selection of several items stays, so that a drag can take all of them. A modifier
 * is read at the click only.
 */
export function pressDownAction(id: string, mods: Modifiers, selected: readonly string[]) {
    if (mods.meta || mods.shift) return 'none'
    return selected.length > 1 && selected.includes(id) ? 'none' : 'single'
}

export function clickAction(id: string, mods: Modifiers, selected: readonly string[]) {
    if (mods.meta) return 'toggle'
    if (mods.shift) return 'range'
    return selected.length > 1 && selected.includes(id) ? 'single' : 'none'
}

export const toggled = (selected: readonly string[], id: string) =>
    selected.includes(id) ? selected.filter(other => other !== id) : [...selected, id]

/** The selection with each id of `order` from `anchor` to `id`. */
export function rangeOf(
    order: readonly string[],
    anchor: string | null,
    id: string,
    selected: readonly string[]
) {
    const from = anchor ? order.indexOf(anchor) : -1
    const to = order.indexOf(id)
    if (from === -1 || to === -1) return [id]
    const range = order.slice(Math.min(from, to), Math.max(from, to) + 1)
    return [...new Set([...selected, ...range])]
}
