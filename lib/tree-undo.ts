import { byOldParent } from './tree-parts'

interface Watch {
    onProgress?: (done: number, total: number) => void
    /** True: no further folder gets its items back */
    shouldStop?: () => boolean
}

/**
 * Takes moved items back, each to its own old folder. A folder that fails does not stop the others. Gives what is not
 * back, and the first failure.
 */
export async function undoMoves<T extends { parent?: string | null }>(
    moved: readonly T[],
    /** `before` is the count of the items of the folders before this one, for the progress */
    send: (
        items: T[],
        parent: string | null,
        before: number
    ) => Promise<{ left: readonly T[]; error?: unknown }>,
    { onProgress, shouldStop }: Watch = {}
) {
    const groups = byOldParent(moved)
    const lost: T[] = []
    let error: unknown = null
    let done = 0
    for (const group of groups) {
        if (shouldStop?.()) {
            lost.push(...group.items)
            continue
        }
        if (groups.length > 1) onProgress?.(done, moved.length)
        try {
            const result = await send(group.items, group.parent, done)
            lost.push(...result.left)
            error ??= result.error ?? null
        } catch (failure) {
            lost.push(...group.items)
            error ??= failure
        }
        done += group.items.length
    }
    return { lost, error }
}
