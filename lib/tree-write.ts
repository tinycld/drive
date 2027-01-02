// The one way of each move, move to the trash and "Undo" of the app: they take all below a folder with them
import { UserError } from '@tinycld/core/client/lib/user-error'
import { type Run, type RunResult, runParts } from './tree-parts'

/** More items than this go to `drive.moveTree` at once: a normal write of so many can end in no time. */
const MOST_IN_A_WRITE = 10

export const NEEDS_CONNECTION =
    'This needs a connection to the server. Nothing changed. Try again when you are online.'

const isSizeRefusal = (error: unknown) =>
    error instanceof Error &&
    (('reason' in error && error.reason === 'too_many_shared_items') ||
        ('code' in error && error.code === 'hook_timeout'))

interface TreeWrite<T> extends Run<T> {
    /** The normal write of all items: at once on the screen, and it can wait for a connection */
    save: () => Promise<unknown>
    isOnline: boolean
}

/**
 * A small selection is one normal write. A large one, or one that the server refuses for its size, goes in calls of
 * `drive.moveTree`. A run that writes nothing throws its failure. One that writes a part gives what is left.
 */
export async function writeTree<T extends { isFolder: boolean }>({
    save,
    isOnline,
    ...run
}: TreeWrite<T>): Promise<RunResult<T>> {
    if (run.items.length <= MOST_IN_A_WRITE) {
        try {
            await save()
            return { moved: [...run.items], left: [], error: null }
        } catch (error) {
            if (!isSizeRefusal(error)) throw error
        }
    } else if (!isOnline) {
        throw new UserError(NEEDS_CONNECTION)
    }
    const result = await runParts(run)
    if (result.error && result.moved.length === 0) throw result.error
    return result
}
