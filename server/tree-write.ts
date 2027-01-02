// `drive.moveTree`: a move or a move to the trash of a selection, above the bounds of the hook of a write. One
// transaction does all: the checks, the write of each item as the person (the rules, the guards and the hooks of a
// normal write), and then the rows of each item and of all below it. So there is no time in which a person who lost a
// folder can still open a file in it. The hook of the commit (`access-rows.ts`) sees the marks and does not do it again.
//
// A client that lost the answer sends the same call again: an item that is at the target already is not written
import { type Db, type RpcContext, reject, type Tx } from 'ferrobase:server'
import { requirePackageWrite } from '@tinycld/core/server/pkgaccess'
import {
    MOST_ITEMS_IN_A_TREE_WRITE,
    MOST_SHARED_IN_A_TREE_MOVE,
    MOST_SHARED_IN_A_TREE_TRASH,
    SHARED_FOR_A_FILE,
    SHARED_FOR_A_FOLDER,
    tooManyFolders,
    tooManyItems,
} from '@tinycld/drive/shared/limits'
import { canWrite } from '@tinycld/drive/shared/roles'
import { roleOn } from './access'
import { followNow } from './access-rows'
import { mayChangeAll } from './guest-share'
import { countLeavesLost, countLeavesShown, itemsOf, type ListItem, leavesOf } from './leaves'
import { countLost, countShown, ownerOfRows, tooMany } from './tree'

const ITEMS = 'drive/items'

export interface TreeArgs {
    items: string[]
    write: 'move' | 'trash'
    /** The target folder of a move. Null: the root */
    parent?: string | null
    /** For an undo: a move writes only the items that are still in this folder. Null: the root */
    from?: string | null
}

const noItem = () => reject('no_such_item', 'This file does not exist.')

const isInTrashByItself = (item: ListItem) => Boolean(item.trashed_at) && !item.trashed_root

/** The trash hides the rows of a person who could write the item, and who can have moved it there just now. */
async function hadWrite(tx: Tx, userId: string, itemId: string) {
    const account = await tx.get('users', userId, { fields: ['role'] as const })
    // As `roleOn`: a guest gets nothing from a group
    const ofGroups = account?.role === 'guest' ? 0 : 1
    // Raw SQL: it only reads
    const found = await tx.sql`SELECT 1 AS found FROM drive_access
        WHERE item = ${itemId} AND can_write = 1 AND hidden = 1 AND (
            user = ${userId} OR (${ofGroups} = 1 AND group_id IN (
                SELECT group_id FROM group_members WHERE user = ${userId}
            ))
        ) LIMIT 1`
    return found.length > 0
}

/**
 * The items that the write changes, as they are before it. Only a person who may write each one goes on: the write
 * makes all other checks, and the count of the rows comes after it.
 */
async function writable(tx: Tx, userId: string, ids: string[], args: TreeArgs) {
    const byId = new Map((await itemsOf(tx, ids)).map(item => [item.id, item]))
    const items: ListItem[] = []
    /** For an undo: the items that the user can write and that are now in a third folder */
    let elsewhere = 0
    for (const id of ids) {
        const item = byId.get(id)
        const isUndo = args.from !== undefined
        // An undo leaves an item that the user cannot read now where it is. It gives the same answer in each folder, so
        // it does not say where the item is
        if (item === undefined) {
            if (isUndo) continue
            // One answer for an item that does not exist and one that the user cannot write
            throw noItem()
        }
        // The owner of an item writes it: `requirePackageWrite` asked all else that `roleOn` asks
        const role = item.owner === userId ? 'owner' : await roleOn(tx, { id: userId }, id)
        if (role === null) {
            if (isUndo) continue
            const isDone = args.write === 'trash' && isInTrashByItself(item)
            if (isDone && (await hadWrite(tx, userId, id))) continue
            throw noItem()
        }
        if (!canWrite(role)) throw noItem()
        // After the right: what another write moved since stays there
        const isThere =
            args.write === 'move'
                ? (item.parent || null) === (args.parent ?? null)
                : isInTrashByItself(item)
        if (isUndo && (item.parent || null) !== args.from) {
            // One that is back already is not somewhere else
            if (!isThere) elsewhere += 1
            continue
        }
        if (!isThere) items.push(item)
    }
    return { items, elsewhere }
}

/** The owner of the tree of each item before the write: one walk for each folder that holds some of them. */
async function ownersBefore(tx: Tx, items: readonly ListItem[]) {
    const ofFolder = new Map<string, string>()
    const owners = new Map<string, string>()
    for (const item of items) {
        const known = item.parent ? ofFolder.get(item.parent) : item.owner
        const owner = known ?? (await ownerOfRows(tx, item.parent, item.owner))
        if (item.parent) ofFolder.set(item.parent, owner)
        owners.set(item.id, owner)
    }
    return owners
}

/** The rows that a list may change: each item costs time too. `leaves` are its items with nothing below them. */
function mostFor(most: number, items: number, leaves: number) {
    const folders = items - leaves
    const spent = SHARED_FOR_A_FILE * leaves + SHARED_FOR_A_FOLDER * folders
    // The item that counts most is free, so one folder has all of the bound
    const left = most - spent + (folders > 0 ? SHARED_FOR_A_FOLDER : SHARED_FOR_A_FILE)
    if (left < 0) throw reject('too_many_items', tooManyFolders)
    return left
}

/** Refuses a move that takes too many rows away. */
async function boundMove(
    tx: Tx,
    items: readonly ListItem[],
    parent: string,
    befores: ReadonlyMap<string, string>
) {
    const ids = items.map(item => item.id)
    const leaves = await leavesOf(tx, await itemsOf(tx, ids))
    const most = mostFor(MOST_SHARED_IN_A_TREE_MOVE, items.length, leaves.length)
    let lost = await countLeavesLost(tx, leaves, parent)
    const done = new Set(leaves.map(item => item.id))
    for (const item of items) {
        if (lost > most) break
        // The rights of an attached item come from its document, so its move takes no row
        if (done.has(item.id) || item.attached_to) continue
        const owners = {
            before: String(befores.get(item.id)),
            after: await ownerOfRows(tx, parent, item.owner),
        }
        lost += await countLost(tx, item.id, parent, owners, most - lost + 1)
    }
    if (lost > most) throw tooMany('move', most)
}

/** As `boundMove`, for a move to the trash. */
async function boundTrash(tx: Tx, items: readonly ListItem[]) {
    const leaves = await leavesOf(tx, items)
    const most = mostFor(MOST_SHARED_IN_A_TREE_TRASH, items.length, leaves.length)
    let hidden = await countLeavesShown(tx, leaves)
    const done = new Set(leaves.map(item => item.id))
    for (const { id } of items) {
        if (hidden > most) break
        if (!done.has(id)) hidden += await countShown(tx, id, most - hidden + 1)
    }
    if (hidden > most) throw tooMany('trash', most)
}

export async function writeTree(db: Db, user: RpcContext['user'], args: TreeArgs) {
    const ids = [...new Set(args.items)]
    // A guest with no row of a level writes only what has an editor share. A trash that was sent again hides the rows
    await requirePackageWrite(
        { db, reject },
        user,
        'drive',
        async () =>
            ids.length <= MOST_ITEMS_IN_A_TREE_WRITE &&
            mayChangeAll(db, user.id, ids, { hiddenToo: args.write === 'trash' })
    )
    if (ids.length > MOST_ITEMS_IN_A_TREE_WRITE) throw reject('too_many_items', tooManyItems)
    const parent = args.parent ?? null
    const isMove = args.write === 'move'
    // The hook of the write gives the time of the server
    const set = () => (isMove ? { parent } : { trashed_at: Date.now() })
    return db.transaction(async tx => {
        const { items, elsewhere } = await writable(tx, user.id, ids, args)
        // Only an undo asks for it
        const skipped = args.from === undefined ? {} : { elsewhere }
        if (items.length === 0) return { written: 0, ...skipped }
        const befores = isMove ? await ownersBefore(tx, items) : new Map<string, string>()
        // All writes before the rows change: a person can lose the own right by a move, and the rules see the rights
        // of before
        for (const { id } of items) await tx.as(user).update(ITEMS, id, set())
        if (isMove) await boundMove(tx, items, parent ?? '', befores)
        else await boundTrash(tx, items)
        // The removal of the rights is a part of this. A failure ends the transaction with the writes above
        await followNow(tx, items, isMove ? (parent ?? '') : null)
        return { written: items.length, ...skipped }
    })
}
