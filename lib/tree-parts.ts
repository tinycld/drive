// How a large move or trash is split into calls of `drive.moveTree`, and the order of the calls
import { MOST_ITEMS_IN_A_TREE_WRITE } from '../shared/limits'

/** Folders cost the server more time than files, so a part has fewer of them. */
const FOLDERS_IN_A_PART = 25

interface Movable {
    isFolder: boolean
}

export function splitParts<T extends Movable>(
    items: readonly T[],
    size: number = MOST_ITEMS_IN_A_TREE_WRITE
): T[][] {
    const parts: T[][] = []
    let part: T[] = []
    let folders = 0
    for (const item of items) {
        const isFull = part.length === size || (item.isFolder && folders === FOLDERS_IN_A_PART)
        if (isFull) {
            parts.push(part)
            part = []
            folders = 0
        }
        part.push(item)
        if (item.isFolder) folders += 1
    }
    if (part.length > 0) parts.push(part)
    return parts
}

/** The server did not do the write for its size: a smaller one can pass. */
export const isSizeRefusal = (error: unknown) =>
    error instanceof Error &&
    (('reason' in error && error.reason === 'too_many_shared_items') ||
        ('code' in error && error.code === 'hook_timeout'))

const isTooLarge = (error: unknown) =>
    isSizeRefusal(error) ||
    (error instanceof Error && 'reason' in error && error.reason === 'too_many_items')

export interface Run<T> {
    items: readonly T[]
    send: (part: T[]) => Promise<unknown>
    /** Before each call, when there is more than one */
    onProgress?: (done: number, total: number) => void
    /** True: no further part goes out */
    shouldStop?: () => boolean
    /** The most items of a part */
    size?: number
}

export interface RunResult<T> {
    moved: T[]
    left: T[]
    /** The items of a call whose answer was lost two times: the server can have done it */
    unknown: T[]
    /** The failure that ended the run, or null */
    error: unknown
}

export const isAnswerLost = (error: unknown) =>
    error instanceof Error && 'code' in error && error.code === 'unknown_outcome'

/** A call that is repeated writes nothing more, so a lost answer is asked for one more time. */
async function sendTwice<T>(send: (part: T[]) => Promise<unknown>, part: T[]) {
    try {
        await send(part)
        return { isLost: false, error: null }
    } catch (error) {
        if (!isAnswerLost(error)) return { isLost: false, error }
    }
    try {
        await send(part)
        return { isLost: false, error: null }
    } catch (error) {
        return { isLost: true, error }
    }
}

/** One part after the other. The first failure ends the run: the parts before it stay written. */
export async function runParts<T extends Movable>(run: Run<T>): Promise<RunResult<T>> {
    const { items, send, onProgress, shouldStop, size } = run
    const waiting = splitParts(items, size)
    const moved: T[] = []
    let unknown: T[] = []
    let error: unknown = null
    let hasParts = waiting.length > 1
    for (let part = waiting.shift(); part; part = waiting.shift()) {
        if (shouldStop?.()) break
        if (hasParts) onProgress?.(moved.length, items.length)
        const sent = await sendTwice(send, part)
        if (sent.error === null) {
            moved.push(...part)
        } else if (!sent.isLost && isTooLarge(sent.error) && part.length > 1) {
            const half = Math.ceil(part.length / 2)
            waiting.unshift(part.slice(0, half), part.slice(half))
            hasParts = true
        } else {
            error = sent.error
            if (sent.isLost) unknown = part
            break
        }
    }
    const done = new Set([...moved, ...unknown])
    return { moved, left: items.filter(item => !done.has(item)), unknown, error }
}

/** The items by the folder that they were in, null for My Files: an undo takes each one back there. */
export function byOldParent<T extends { parent?: string | null }>(items: readonly T[]) {
    const groups = new Map<string | null, T[]>()
    for (const item of items) {
        const parent = item.parent || null
        const group = groups.get(parent)
        if (group) group.push(item)
        else groups.set(parent, [item])
    }
    return [...groups].map(([parent, group]) => ({ parent, items: group }))
}
