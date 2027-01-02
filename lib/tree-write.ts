// The one way of each move, move to the trash and "Undo" of the app: they take all below a folder with them
import { UserError } from '@tinycld/core/client/lib/user-error'
import { isSizeRefusal, type Run, type RunResult, runParts } from './tree-parts'

/** More items than this go to `drive.moveTree` at once: a normal write of so many can end in no time. */
export const MOST_IN_A_WRITE = 10

export const NEEDS_CONNECTION =
    'This needs a connection to the server. Nothing changed. Try again when you are online.'

interface TreeWrite<T> extends Run<T> {
    /** The normal write of all items: at once on the screen, and it can wait for a connection */
    save: () => Promise<unknown>
    isOnline: boolean
}

/**
 * A small selection is one normal write. A large one, or one that the server refuses for its size, goes in calls of
 * `drive.moveTree`. A run that fails gives what moved, what is left and the failure.
 */
export async function writeTree<T extends { isFolder: boolean }>({
    save,
    isOnline,
    ...run
}: TreeWrite<T>): Promise<RunResult<T>> {
    if (run.items.length <= MOST_IN_A_WRITE) {
        try {
            await save()
            return { moved: [...run.items], left: [], unknown: [], error: null }
        } catch (error) {
            if (!isSizeRefusal(error)) throw error
        }
    } else if (!isOnline) {
        throw new UserError(NEEDS_CONNECTION)
    }
    return runParts(run)
}
