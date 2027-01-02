// The row of a drag on a device keeps its view: the events of the touch go to that view, and a row that the list gives to
// another item gets no more of them. FlashList gives a view only to a row of the same type, so a type of its own keeps
// the view with its row, and draws no other row. One case stays: a row comes or goes above the held row while that one
// is far from the screen. FlashList then lets the view go, and the drag ends (`use-row-hold.ts`)

/** The type of a row for `getItemType` of a list. */
export function itemTypeOf(type: string, id: string, heldId: string | null) {
    return id === heldId ? 'held' : type
}
