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
    ) => Promise<{
        left: readonly T[]
        /** The items of a call with no answer: the server can have done it */
        unknown?: readonly T[]
        /** How many items the server left where they are, because they are somewhere else now */
        elsewhere?: number
        error?: unknown
    }>,
    { onProgress, shouldStop }: Watch = {}
) {
    const groups = byOldParent(moved)
    const lost: T[] = []
    const unknown: T[] = []
    let elsewhere = 0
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
            unknown.push(...(result.unknown ?? []))
            elsewhere += result.elsewhere ?? 0
            error ??= result.error ?? null
        } catch (failure) {
            lost.push(...group.items)
            error ??= failure
        }
        done += group.items.length
    }
    return { lost, unknown, elsewhere, error }
}
