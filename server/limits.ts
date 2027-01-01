// The bound of the two writes that change the rights of a full tree in their own transaction: a move out of shared
// folders and a move to the trash. Such a write has the time limit of a `beforeCommit` hook, and it cannot go in parts
// until G199. Measured 2027-01-01 on a loaded Apple Silicon Mac, at 10,000 rows of `drive/access`: the move out took
// 97 to 123 ms, and the move to the trash 119 to 365 ms, both within the limits. The margin is small: with the limits
// of server code divided by 4, both writes pass at 2,500 rows, the move out fails at 5,000 rows, and both fail at
// 10,000 rows. A failed write changes nothing. A tree with no row of `drive/access` is not refused, and it has a limit
// of time too: 50,000 items pass, and 200,000 end in `hook_timeout`.
export const RIGHTS_AT_MOST = 10_000

// With a comma at each thousand. The engine of server code has no locale data
const AT_MOST = String(RIGHTS_AT_MOST).replace(/\B(?=(\d{3})+$)/g, ',')
const TOO_MANY = `The files in this folder are shared more than ${AT_MOST} times in total.`
export const TOO_MANY_MOVED = `${TOO_MANY} Move the folders in it one by one.`
export const TOO_MANY_TRASHED = `${TOO_MANY} Move the folders in it to the trash one by one.`
export const TOO_MANY_DELETED = `A folder of another person in here has files that are shared more than ${AT_MOST} times in total. Restore this folder, move the folders out of that one, and delete it again.`
