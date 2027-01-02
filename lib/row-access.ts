/** The name of the button "⋯" of an item, and of the same action of its row. */
export const moreLabelOf = (itemName: string) => `More actions for ${itemName}`

/** The name of a row: its parts that show, and no other. */
export const labelOf = (...shown: (string | false | null | undefined)[]) =>
    shown.filter(Boolean).join(' ')
