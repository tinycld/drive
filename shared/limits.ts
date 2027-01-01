// The bounds of the writes that change many rows of `drive/access` in their own transaction, and their texts, for the
// server and for the client. A row is one item times one share, or the owner of the tree.
//
// All `beforeCommit` hooks of a collection share 100 ms of CPU, and such a write cannot go in parts until G199 of
// Ferrobase. At the pin that corrects G199, these constants, the function `drive.countShared` and
// `lib/tree-write-timeout.ts` go.
//
// Each write passes 10 of 10 at its number with a limit of 25 ms, a margin of 4 for a slow server. Measure it again
// before you make a number larger. The largest sizes, measured 2027-01-01 on a loaded Apple M4 Pro with 1 share and with
// 10 shares of one folder:
//   move out of a share       2,000 passed, 2,250 did not (10 shares: 3,750 passed)
//   move, no row goes away    5,000 passed, 5,500 did not
//   move to the trash         3,500 passed, 3,750 did not (10 shares: 5,000 passed)
//   new role of a share       6,500 passed, 7,000 did not (10 shares in one write: 3,250 passed, 3,500 did not)
// The number of a new role is for all shares of one write. On a machine with more load, the move with no row that goes
// away at 5,000, and the trash at 3,500 and 3,000, did not always pass, so their numbers are lower.
// A move into a share, a restore, and the end of a share or of a group passed at 64,000. A write within a bound can
// still end in `hook_timeout` on a very busy server, and then it changes nothing.

/**
 * A move that takes rows away. The move of a rule and the moves of a delete for good run the same hook, so they have the
 * same number. The hook of a rule counts nothing, because the action counts outside it: a rule passed at 4,500. One
 * number for each move is easier to tell a person.
 */
export const MOST_SHARED_IN_A_MOVE = 2_000
/** A move that takes no row away, but whose item has a row of a share above it: the hook still walks the tree. */
export const MOST_SHARED_IN_A_MOVE_INSIDE = 4_000
export const MOST_SHARED_IN_A_TRASH = 2_500
export const MOST_SHARED_IN_A_ROLE_CHANGE = 3_000

export type TreeWrite = 'move' | 'trash'

/** How often the files are shared: a count, "more than" a bound, or not known. */
export type SharedCount = number | { moreThan: number } | null

// With a comma at each thousand. The engine of server code has no locale data
const digits = (value: number) => String(value).replace(/\B(?=(\d{3})+$)/g, ',')

function times(count: SharedCount) {
    if (count === null) return 'very many times'
    if (typeof count === 'number') return `${digits(count)} times in total`
    return `more than ${digits(count.moreThan)} times in total`
}

const PARTS: Record<TreeWrite, string> = {
    move: 'Move the folders in it one by one.',
    trash: 'Move the folders in it to the trash one by one.',
}

export const sharedTooOften = (write: TreeWrite, count: SharedCount) =>
    `The files in this folder are shared ${times(count)}. That is too much for one step. ${PARTS[write]} Nothing changed.`

export const foreignSharedTooOften = `A folder of another person in here has files that are shared ${times({ moreThan: MOST_SHARED_IN_A_MOVE })}. Restore this folder, move the folders out of that one, and delete it again. Nothing was deleted.`

export const roleChangeTooLarge =
    'This folder has too many files to change the role in one step. Remove the share and make a new one.'
