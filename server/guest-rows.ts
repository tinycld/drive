// The guests whose answer to "do you hold a share in drive" can differ after a write, for `core/package_guests`.
// A guest holds one when a row of `drive/access` of a share is theirs and is not hidden, as for `driveShares`. Such a
// row below the item of the share has a row of the guest on that item above it. So the answer changes only when a
// share starts or ends, or when the row on the item that a share names is hidden or shown
import type { Tx } from 'ferrobase:server'
import { updatePackageGuests } from '@tinycld/core/server/package-guests'

export const updateGuests = (db: Tx, userIds: readonly (string | null | undefined)[]) =>
    updatePackageGuests(db, userIds, 'drive')

/**
 * For a write that moved these items, or put them in the trash or took them out. It gives core only the guests whose
 * row in `core/package_guests` can be wrong now, as each one costs the write time:
 * - a guest with a row, with hidden shares and no other one, wherever they are: the write hid their last share;
 * - a guest with no row and a share of one of these items: the write can have shown it.
 * It starts at the guests and not at the folder, as a walk of the folder takes more time than the write has
 */
export async function updateGuestsOfTree(db: Tx, itemIds: readonly string[]) {
    // Raw SQL: it only reads, also the rows of core
    const held = await db.sql<{ user: string }>`SELECT g.user AS user FROM core_package_guests AS g
            WHERE g.pkg = 'drive'
                AND NOT EXISTS (SELECT 1 FROM drive_access AS a
                    WHERE a.user = g.user AND a.share IS NOT NULL AND a.hidden = 0)
                AND EXISTS (SELECT 1 FROM drive_access AS a
                    WHERE a.user = g.user AND a.share IS NOT NULL)
        UNION
        SELECT s.user FROM json_each(${JSON.stringify(itemIds)}) AS ids
            CROSS JOIN drive_shares AS s ON s.item = ids.value
            CROSS JOIN users AS u ON u.id = s.user
            WHERE u.role = 'guest' AND NOT EXISTS (
                SELECT 1 FROM core_package_guests AS g WHERE g.user = s.user AND g.pkg = 'drive')`
    await updateGuests(
        db,
        held.map(row => row.user)
    )
}
