import { byOldParent } from './tree-parts'

/**
 * Takes moved items back, each to its own old folder. A folder that fails does not stop the others. Gives what is not
 * back, and the first failure.
 */
export async function undoMoves<T extends { parent?: string | null }>(
    moved: readonly T[],
    send: (items: T[], parent: string | null) => Promise<{ left: readonly T[]; error?: unknown }>
) {
    const lost: T[] = []
    let error: unknown = null
    for (const group of byOldParent(moved)) {
        try {
            const result = await send(group.items, group.parent)
            lost.push(...result.left)
            error ??= result.error ?? null
        } catch (failure) {
            lost.push(...group.items)
            error ??= failure
        }
    }
    return { lost, error }
}
