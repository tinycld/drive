// A move out of a share, and the trash of a folder with shared files, can end in `hook_timeout` within the bound. This
// gives them the text of the refusal, until G199 of Ferrobase (`shared/limits.ts`). The screen calls `drive.countShared`
// after the error, and gives its count, or null when that call fails
import { type SharedCount, sharedTooOften, type TreeWrite } from '../shared/limits'

const isTimeout = (error: unknown) =>
    error instanceof Error && 'code' in error && error.code === 'hook_timeout'

/**
 * The text for a write that did not end in time, or null when the error has no text of its own here. `write` is null
 * for each write that is not one of the two.
 */
export function treeTimeoutText(error: unknown, write: TreeWrite | null, count: SharedCount) {
    // With no shared file, the write is not one of the two
    if (write === null || count === 0 || !isTimeout(error)) return null
    return sharedTooOften(write, count)
}
