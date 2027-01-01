// The bound of the two writes that change the rights of a full tree in their own transaction, a move out of shared
// folders and a move to the trash, and the text of that bound, for the server and for the client.
//
// Such a write has the time limit of a `beforeCommit` hook, and it cannot go in parts until G199 of Ferrobase. At the
// pin that corrects G199, this constant, the function `drive.countShared` and `lib/tree-write-timeout.ts` go.
//
// The number is at the edge: the product has no lower limit of size by choice. Measured 2027-01-01 on a loaded Apple
// Silicon Mac, at 10,000 rows of `drive/access`: the move out took 97 to 123 ms, and the move to the trash 119 to 365
// ms, both within the limits. With the limits of server code divided by 4, both writes pass at 2,500 rows, the move out
// fails at 5,000 rows, and both fail at 10,000 rows. A write within the bound can so end in `hook_timeout`, and then it
// changes nothing. A tree with no row of `drive/access` is not refused, and it has a limit of time too: 50,000 items
// pass, and 200,000 end in `hook_timeout`.
export const RIGHTS_AT_MOST = 10_000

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

export const foreignSharedTooOften = `A folder of another person in here has files that are shared ${times({ moreThan: RIGHTS_AT_MOST })}. Restore this folder, move the folders out of that one, and delete it again. Nothing was deleted.`
