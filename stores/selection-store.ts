import { create } from '@tinycld/core/client/lib/store'
import { resetOnUserChange } from '@tinycld/core/client/lib/store-reset'
import { rangeOf, toggled } from '../lib/selection-gesture'

interface SelectionState {
    /** The page of the selection. Another page has none. */
    listKey: string
    ids: string[]
    /** The start of a range. */
    anchor: string | null
    /** The row of the keys. */
    focus: string | null
    select: (listKey: string, id: string) => void
    toggle: (listKey: string, id: string) => void
    range: (listKey: string, order: readonly string[], id: string) => void
    set: (listKey: string, ids: string[]) => void
    setFocus: (listKey: string, id: string) => void
    clear: () => void
    /** An item that left the list leaves the selection. */
    keep: (listKey: string, shown: readonly string[]) => void
}

const NONE: string[] = []

export const selectedOf = (state: Pick<SelectionState, 'listKey' | 'ids'>, listKey: string) =>
    state.listKey === listKey ? state.ids : NONE

export const useSelectionStore = create<SelectionState>()(set => ({
    listKey: '',
    ids: NONE,
    anchor: null,
    focus: null,
    select: (listKey, id) => set({ listKey, ids: [id], anchor: id, focus: id }),
    toggle: (listKey, id) =>
        set(state => ({
            listKey,
            ids: toggled(selectedOf(state, listKey), id),
            anchor: id,
            focus: id,
        })),
    range: (listKey, order, id) =>
        set(state => {
            const anchor = state.listKey === listKey ? state.anchor : null
            return {
                listKey,
                ids: rangeOf(order, anchor, id, selectedOf(state, listKey)),
                anchor: anchor ?? id,
                focus: id,
            }
        }),
    // The anchor stays: a box has no row that it starts from
    set: (listKey, ids) => set({ listKey, ids }),
    setFocus: (listKey, id) =>
        set(state => ({ listKey, focus: id, ids: selectedOf(state, listKey) })),
    // The keys start again from the first row
    clear: () => set({ ids: NONE, anchor: null, focus: null }),
    keep: (listKey, shown) =>
        set(state => {
            if (state.listKey !== listKey) return state
            const present = new Set(shown)
            const ids = state.ids.filter(id => present.has(id))
            return ids.length === state.ids.length ? state : { ids }
        }),
}))

resetOnUserChange(useSelectionStore)
