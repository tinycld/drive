// The one place that says what the rows of `drive/access` of the user permit: the menu, the bar and the drag ask here

interface Grant {
    item: string
    role: string
    share?: string | null
    can_write: boolean
}

/**
 * `grants` are the rows of the user that are not hidden. For a guest only a row of a share counts, also on an item of
 * their own, as on the server (`server/guest-share.ts`).
 */
export function rightsOfGrants(grants: readonly Grant[], isGuest: boolean) {
    const counted = isGuest ? grants.filter(grant => Boolean(grant.share)) : grants
    const itemsOf = (rows: readonly Grant[]) => new Set(rows.map(grant => grant.item))
    return {
        writable: itemsOf(counted.filter(grant => grant.can_write)),
        /** Items of other people in a tree of the user */
        treeOwned: itemsOf(counted.filter(grant => grant.role === 'owner')),
        /** Items that a row reaches, with each role: a guest stars only these */
        shared: itemsOf(counted),
    }
}
