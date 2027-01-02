export const namesOf = (items: readonly { name: string }[]) =>
    items.length === 1 ? `“${items[0]?.name}”` : `${items.length} items`

/** The message after a move to the trash. */
export function trashedText(
    items: readonly { name: string }[],
    { own, lost }: { own: readonly unknown[]; lost: readonly unknown[] },
    ownerName?: string
) {
    const isOne = items.length === 1
    if (lost.length === items.length) {
        return isOne
            ? `${ownerName || 'Its owner'} can restore it from the trash.`
            : 'Their owners can restore them from the trash.'
    }
    const owners = isOne ? ' of its owner' : ' of their owners'
    const place = own.length === 0 ? owners : ''
    const here = `${namesOf(items)} ${isOne ? 'is' : 'are'} in the trash${place}.`
    if (lost.length === 0) return here
    return `${here} Only their owners can restore ${lost.length} of them.`
}

/** The question before a move to the trash of items that the person cannot restore. */
export function lostText(lost: readonly { name: string }[], all: number, ownerName?: string) {
    if (all === 1) return `Only ${ownerName || 'its owner'} can restore it.`
    if (lost.length === 1) return `Only its owner can restore ${namesOf(lost)}.`
    return `Only their owners can restore ${lost.length} of these items.`
}
