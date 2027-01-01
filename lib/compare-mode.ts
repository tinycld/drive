/** The version itself, its changes from the version before it, or the changes from it to the saved file of now. */
export type CompareMode = 'none' | 'previous' | 'current'

export type ComparePlan =
    | { previewId: string | undefined; compare: CompareMode }
    | { previewId: string; compare: 'versions'; otherId: string }

interface Picked {
    id: string
    number: number
}

/** With a second picked version, the newer of the two shows with the changes from the older one. */
export function comparePlan(
    selected: Picked | undefined,
    base: Picked | undefined,
    mode: CompareMode
): ComparePlan {
    if (!selected || !base || base.id === selected.id) {
        return { previewId: selected?.id, compare: mode }
    }
    const [older, newer] = base.number < selected.number ? [base, selected] : [selected, base]
    return { previewId: newer.id, compare: 'versions', otherId: older.id }
}

/** The route that makes the HTML of the plan. */
export function renderPath(plan: ComparePlan) {
    const route = plan.compare === 'none' ? 'render' : 'compare'
    const address = `/api/drive/versions/${route}?version=${plan.previewId}`
    if (plan.compare === 'current') return `${address}&with=current`
    return plan.compare === 'versions' ? `${address}&with=${plan.otherId}` : address
}
