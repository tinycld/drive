/** The longest name of a version. */
export const LABEL_CHARS = 500

// The bounds of the writes that change many rows of `drive/access` in their own transaction, and their texts, for the
// server and for the client. A row is one item times one share, or the owner of the tree.
//
// All `beforeCommit` hooks of a collection share 100 ms of CPU, and such a write cannot go in parts until G199 of
// Ferrobase. At the pin that corrects G199, these constants go.
//
// A number is for a series of 10 of 10 at its bound with a limit of 25 ms, a margin of 4 for a slow server. A move does
// not always hold it, see below. Measure again before you make a number larger. Measured 2027-01-01 on a loaded Apple
// M4 Pro, with 1 share and with 10 shares of one folder:
//   write                     bound    measured
//   move that ends rows       2,000    at 2,000 with 1 share, 1 of 5 series failed one time, so the margin is a little
//                                      under 4 (10 shares: 3,750 passed). A rule: 4,500 passed
//   move to the trash         2,500    3,500 passed, 3,750 did not (10 shares: 5,000 passed)
//   new role of a share       2,000    5 of 5 series passed, also with 10 shares in one write. At 2,500 the series
//                                      with 10 shares failed 1 of 5
//   move that ends no row     none     64,000 passed (also 10 shares)
//   move into a share         none     64,000 passed (also 10 shares)
//   restore                   none     64,000 passed
//   end of a share or group   none     64,000 passed
//   is a file of another      none     own tree: 64,000 files of others in the trees of the person passed (a
//   person in the folder               `before` hook). Tree of another person: the bound of a move
// A bound counts the rows of all items, or of all shares, of one write. Each item of a write costs time too, which no
// bound counts: a move of 10 files in one write passed and of 25 did not, a move to the trash of 50 passed and of 100
// did not. A write within a bound can still end in `hook_timeout` on a very busy server, and then it changes nothing.

/**
 * A move that takes rows away. The moves of a delete for good run the same hook, so they have the same number. The move
 * of a rule takes the rows away in its own transaction, as `drive.moveTree` does, and has the bound of that below.
 */
export const MOST_SHARED_IN_A_MOVE = 2_000
export const MOST_SHARED_IN_A_TRASH = 2_500
export const MOST_SHARED_IN_A_ROLE_CHANGE = 2_000
/**
 * The most items that one write takes out of the trash: each one costs its hook time, and no bound counts it. Measured
 * 10 of 10 at 25 ms, with 1 and 10 shares, for files and for folders. 25 items failed 1 to 3 of 10 series.
 */
export const MOST_ITEMS_IN_A_RESTORE = 10

// The limits of one zip, until G159 of Ferrobase: each byte goes through JavaScript in one call. An entry is a file or a
// folder. The number of entries is small because each opened file stays in the 16 MiB of the call until its end, so
// many `files.get` in one call end with "out of memory" (G231 of Ferrobase): measured 2027-01-01, 3,500 small files
// pass and 4,000 end that way
export const ZIP_ENTRIES_AT_MOST = 2_000
export const ZIP_BYTES_AT_MOST = 500 * 1024 * 1024
export const ZIP_DEPTH_AT_MOST = 64

const ZIP_REASONS = {
    entries: 'It has more than 2,000 files and folders.',
    bytes: 'Its files are more than 500 MB.',
    depth: 'Its folders are more than 64 levels deep.',
}

export const zipTooLarge = (reason: keyof typeof ZIP_REASONS) =>
    `This folder is too large to download at once. ${ZIP_REASONS[reason]}`

// `drive.moveTree` does the rows in its transaction and not in the hooks. Measured 10 of 10 with 250 ms of CPU for the
// transaction (a quarter) and 25 ms for each hook, with 1 and 10 shares, on a machine with much other load:
//   rows of one folder that a move takes away      8,000 passed (the call took 100 to 300 ms; at 12,000 up to 560 ms)
//   or a trash hides
//   files, or folders with nothing in them         75 passed (shared 0, 1 and 10 times); 100 did not each time with
//                                                  10 shares: the log of each item has its share of the 100 ms of the
//                                                  hooks of the commit
//   folders with something in them                 shared 1 time 100 passed, 10 times 50; at 25 the call stays
//                                                  near 300 ms
//   rows that a move gives                         not counted: 75 files into a folder with 10 and 50 shares passed;
//                                                  with 200 they did not (with the full limits they did)
// The writer is held for the time of the call, and each other write of the server waits for it. So a bound is where that
// time stays near 300 ms, not where the transaction ends. The costs add: a list has one budget, in which each item
// counts as rows, and the one that counts most is free
export const MOST_SHARED_IN_A_TREE_MOVE = 8_000
export const MOST_SHARED_IN_A_TREE_TRASH = 8_000
export const MOST_ITEMS_IN_A_TREE_WRITE = 75
/** What an item with nothing below it counts: its rows go in one statement with those of the others. */
export const SHARED_FOR_A_FILE = 70
/** What an item with something below it counts, and its rows come on top. */
export const SHARED_FOR_A_FOLDER = 300

export type TreeWrite = 'move' | 'trash'

/** How often the files are shared: "more than" a bound. */
export type SharedCount = { moreThan: number }

// With a comma at each thousand. The engine of server code has no locale data
const digits = (value: number) => String(value).replace(/\B(?=(\d{3})+$)/g, ',')

const times = ({ moreThan }: SharedCount) => `more than ${digits(moreThan)} times in total`

// One text for one folder and for a selection. Short: a file client gets no refusal text above 200 characters
const PARTS: Record<TreeWrite, string> = {
    move: 'Move fewer folders at a time, or the folders in them one by one.',
    trash: 'Move fewer folders to the trash at a time, or the folders in them one by one.',
}

export const sharedTooOften = (write: TreeWrite, count: SharedCount) =>
    `These files are shared ${times(count)}. That is too much for one step. ${PARTS[write]} Nothing changed.`

export const foreignSharedTooOften = `A folder of another person in here has files that are shared ${times({ moreThan: MOST_SHARED_IN_A_MOVE })}. Restore this folder, move the folders out of that one, and delete it again. Nothing was deleted.`

export const tooManyItems = `That is more than ${digits(MOST_ITEMS_IN_A_TREE_WRITE)} files in one step. Select fewer. Nothing changed.`

export const tooManyFolders =
    'That is too many folders for one step. Select fewer. Nothing changed.'

export const roleChangeTooLarge =
    'This folder has too many files to change the role in one step. Remove the share and make a new one.'
