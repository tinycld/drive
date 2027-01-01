/**
 * Who can take the items back after a move to the trash. The person can restore own items and items in the own tree.
 * The trash hides each other item from the person, and only its owner restores it.
 */
export function trashPlan<T extends { id: string; ownerId: string }>(
    items: readonly T[],
    userId: string | null,
    treeOwned: ReadonlySet<string>
) {
    const own = items.filter(item => item.ownerId === userId)
    const others = items.filter(item => item.ownerId !== userId)
    return {
        own,
        tree: others.filter(item => treeOwned.has(item.id)),
        lost: others.filter(item => !treeOwned.has(item.id)),
    }
}
