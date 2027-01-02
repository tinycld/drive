// What a screen reader gets of a row. A row of a device is one element for it, so the buttons in the row are out of its
// reach: their work is there as actions of the row

export interface RowAction {
    name: string
    label: string
    onPress: () => void
}

/** The name of the button "⋯" of an item, and of the same action of its row. */
export const moreLabelOf = (itemName: string) => `More actions for ${itemName}`

export const actionsA11y = (actions: readonly RowAction[]) => ({
    accessibilityActions: actions.map(({ name, label }) => ({ name, label })),
    onAccessibilityAction: ({ nativeEvent }: { nativeEvent: { actionName: string } }) =>
        actions.find(action => action.name === nativeEvent.actionName)?.onPress(),
})

/** The name of a row: its parts that show, and no other. */
export const labelOf = (...shown: (string | false | null | undefined)[]) =>
    shown.filter(Boolean).join(' ')
