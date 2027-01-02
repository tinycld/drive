// `drive.moveTree`: a move or a move to the trash of a selection, above the bounds of the hook of a write. One
// transaction does all: the checks, the write of each item as the person (the rules, the guards and the hooks of a
// normal write), and then the rows of each item and of all below it. So there is no time in which a person who lost a
// folder can still open a file in it. The hook of the commit (`access-rows.ts`) sees the marks and does not do it again
import { type Db, type RpcContext, reject, type Tx } from 'ferrobase:server'
import { requirePackageWrite } from '@tinycld/core/server/pkgaccess'
import {
    MOST_ITEMS_IN_A_TREE_WRITE,
    MOST_SHARED_IN_A_TREE_MOVE,
    MOST_SHARED_IN_A_TREE_TRASH,
    SHARED_FOR_AN_ITEM,
    tooManyItems,
} from '@tinycld/drive/shared/limits'
import { canWrite } from '@tinycld/drive/shared/roles'
import { roleOn } from './access'
import { followNow } from './access-rows'
import { countLost, countShown, ownerOfTree, tooMany } from './tree'

const ITEMS = 'drive/items'
const FIELDS = [
    'name',
    'owner',
    'parent',
    'attached_to',
    'is_folder',
    'trashed_at',
    'trashed_root',
] as const

export interface TreeArgs {
    items: string[]
    write: 'move' | 'trash'
    /** The target folder of a move. Null: the root */
    parent?: string | null
}

/**
 * The item before its write. Only a person who may write it goes on: the write makes all other checks, and the count of
 * its rows comes after it.
 */
async function writable(tx: Tx, userId: string, itemId: string) {
    const item = await tx.get(ITEMS, itemId, { fields: FIELDS })
    const role = item && (await roleOn(tx, { id: userId }, itemId))
    // One answer for an item that does not exist and one that the user cannot write
    if (item === null || role === null || !canWrite(role)) {
        throw reject('no_such_item', 'This file does not exist.')
    }
    return item
}

type Item = Awaited<ReturnType<typeof writable>>

/** The rows that a list of `items` may change: each item costs time too. */
const mostFor = (most: number, items: number) => most - SHARED_FOR_AN_ITEM * Math.max(items - 1, 0)

/** Refuses a move that takes too many rows away. The owners of the trees are those of before the writes. */
async function boundMove(tx: Tx, items: readonly Item[], parent: string, befores: string[]) {
    const most = mostFor(MOST_SHARED_IN_A_TREE_MOVE, items.length)
    let lost = 0
    for (const [at, item] of items.entries()) {
        const owners = {
            before: String(befores[at]),
            after: await ownerOfTree(tx, parent, item.owner),
        }
        lost += await countLost(tx, item.id, parent, owners, most - lost + 1)
        if (lost > most) throw tooMany('move', most)
    }
}

/** As `boundMove`, for a move to the trash. */
async function boundTrash(tx: Tx, items: readonly Item[]) {
    const most = mostFor(MOST_SHARED_IN_A_TREE_TRASH, items.length)
    let hidden = 0
    for (const { id } of items) {
        hidden += await countShown(tx, id, most - hidden + 1)
        if (hidden > most) throw tooMany('trash', most)
    }
}

export async function writeTree(db: Db, user: RpcContext['user'], args: TreeArgs) {
    await requirePackageWrite({ db, reject }, user, 'drive')
    const ids = [...new Set(args.items)]
    if (ids.length > MOST_ITEMS_IN_A_TREE_WRITE) throw reject('too_many_items', tooManyItems)
    const parent = args.parent ?? null
    const isMove = args.write === 'move'
    // The hook of the write gives the time of the server
    const set = () => (isMove ? { parent } : { trashed_at: Date.now() })
    return db.transaction(async tx => {
        const items: Item[] = []
        const befores: string[] = []
        for (const id of ids) {
            const item = await writable(tx, user.id, id)
            // In the folder, or in the trash by itself, already
            const isThere = isMove
                ? (item.parent || null) === parent
                : Boolean(item.trashed_at) && !item.trashed_root
            if (isThere) continue
            items.push(item)
            if (isMove) befores.push(await ownerOfTree(tx, item.parent, item.owner))
        }
        // All writes before the rows change: a person can lose the own right by a move, and the rules see the rights
        // of before
        for (const { id } of items) await tx.as(user).update(ITEMS, id, set())
        if (isMove) await boundMove(tx, items, parent ?? '', befores)
        else await boundTrash(tx, items)
        // The removal of the rights is a part of this. A failure ends the transaction with the writes above
        await followNow(tx, items)
        return { written: items.length }
    })
}
