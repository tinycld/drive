// The writes of the tree: the checks that a rule cannot make, the fields that the server gives, and the rows of
// `drive/access` that a write changes. A rule for "can write the parent, also through a group" needs two join steps.
import { hooks, newId, reject, type Tx } from 'ferrobase:server'
import { packageGrantOf } from '@tinycld/core/server/pkgaccess'
import {
    MOST_ITEMS_IN_A_TREE_WRITE,
    MOST_SHARED_IN_A_MOVE,
    MOST_SHARED_IN_A_ROLE_CHANGE,
    roleChangeTooLarge,
} from '@tinycld/drive/shared/limits'
import { mimeOf } from '@tinycld/drive/shared/mime'
import { isItemName, NAME_TEXT } from '@tinycld/drive/shared/name'
import { canWrite } from '@tinycld/drive/shared/roles'
import { isTemplate } from '@tinycld/drive/shared/template-naming'
import { roleOn } from './access'
import { updateGuestsOfTree } from './guest-rows'
import { mayChange } from './guest-share'
import { hideLeaves, itemsOf, type ListItem, leavesOf, moveLeaves } from './leaves'
import { freeNameOf } from './names'
import { hasOwnerRows } from './owner-rows'
import {
    type Changed,
    COPY_MARK,
    giveRights,
    grantsOf,
    hasChildren,
    hideTree,
    insertRights,
    isInTrash,
    ownerOfRows,
    type Place,
    placeOf,
    placeOfWritten,
    type Right,
    type Row,
    rightsFor,
    roleRow,
    showItem,
    takeRights,
    tooMany,
} from './tree'
import { enqueueMarks, enqueueSpread } from './tree-jobs'

const noFolder = () => reject('no_such_folder', 'This folder does not exist.', { field: 'parent' })
const noItem = () => reject('no_such_item', 'This file does not exist.', { field: 'attached_to' })
const attachedFolder = () =>
    reject(
        'attached_folder',
        'A folder cannot be attached, and nothing can be attached to a folder.',
        {
            field: 'attached_to',
        }
    )
const folderInTrash = () =>
    reject('parent_in_trash', 'This folder is in the trash.', { field: 'parent' })
const itemInTrash = () => reject('item_in_trash', 'This is in the trash. Restore it first.')

// WebDAV writes as the user, and a COPY makes its items below a folder that it marks
const isOfServer = (user: { session: { kind: string } } | null) => user?.session.kind === 'server'

// One answer for an item that does not exist and one that the user cannot write
async function requireFolder(db: Tx, userId: string, folderId: string) {
    const role = await roleOn(db, { id: userId }, folderId)
    if (role === null || !canWrite(role)) throw noFolder()
    const folder = await db.get('drive/items', folderId, { fields: ['is_folder'] as const })
    if (!folder?.is_folder) throw noFolder()
}

/**
 * The folder is of a WebDAV copy that this person makes. Its rows of `drive/access` are hidden, so `roleOn` gives a
 * guest, who does not own the copy, no role there
 */
async function isRunningCopy(db: Tx, folderId: string | null | undefined, userId: string) {
    if (!folderId) return false
    const fields = ['is_folder', 'trashed_at', 'created_by'] as const
    const folder = await db.get('drive/items', folderId, { fields })
    return Boolean(
        folder?.is_folder && folder.trashed_at === COPY_MARK && folder.created_by === userId
    )
}

async function requireDocument(db: Tx, userId: string, itemId: string) {
    const role = await roleOn(db, { id: userId }, itemId)
    if (role === null || !canWrite(role)) throw noItem()
}

// Not for server code: WebDAV refuses such a name itself, and its copy of a folder keeps the names of old items
function requireName(name: string, user: { session: { kind: string } } | null) {
    if (!isOfServer(user) && !isItemName(name)) {
        throw reject('bad_name', NAME_TEXT, { field: 'name' })
    }
}

/**
 * What a guest with no row of a level makes belongs to the owner of the top folder, who also pays its storage. The guest
 * keeps the role of the share on it by the rows of `drive/access`. The rights of an attached item come from its
 * document, so a folder beside it must be in the same tree
 */
async function ownerForGuest(
    db: Tx,
    { parent, attached_to }: { parent?: string | null; attached_to?: string | null }
) {
    const ownerAbove = async (item: string) =>
        (await placeOf(db, item, { viaDocument: true })).owner
    const above = attached_to || parent
    const owner = above ? await ownerAbove(above) : null
    if (!owner || (parent && (await ownerAbove(parent)) !== owner)) throw noFolder()
    return owner
}

hooks.before('drive/items', 'create', async ({ record, user, authority, db }) => {
    if (authority === 'user') {
        // With no caller (`db.as` in a job), the create rule holds `owner` to the user of the write
        const writer = user?.id ?? record.owner
        // With no owner, the validation refuses the record
        if (!writer) return
        record.created_by = writer
        record.created_at = Date.now()
        record.updated = record.created_at
        const isInOwnCopy = isOfServer(user) && (await isRunningCopy(db, record.parent, writer))
        if (record.parent && !isInOwnCopy) await requireFolder(db, writer, record.parent)
        if (record.attached_to) await requireDocument(db, writer, record.attached_to)
        // Before the name: a name is free for the owner
        if ((await packageGrantOf(db, { id: writer }, 'drive')) === 'shared') {
            record.owner = await ownerForGuest(db, record)
        }
        for (const above of [record.parent, record.attached_to]) {
            if (above && !isOfServer(user) && (await isInTrash(db, above))) throw folderInTrash()
        }
    }
    // For each authority, and after the checks of the rights: a stranger learns nothing of the document. Only a file is
    // attached, and only to a file. A guard holds both fields after the create
    if (record.attached_to) {
        const fields = ['is_folder'] as const
        const document = await db.get('drive/items', record.attached_to, { fields })
        if (record.is_folder || document?.is_folder) throw attachedFolder()
    }
    // A size with no file would fill a storage limit with bytes that are not there
    if (!record.file) record.size = 0
    // A file client gives no size, and the real one comes after the write (`sizes.ts`). One byte, so that a full storage
    // refuses the file
    else if (isOfServer(user) && !record.size) record.size = 1
    if (!record.owner || !record.name) return
    requireName(record.name, user)
    // One form of each accent, so that two names that look the same are the same. Not for server code: WebDAV finds an
    // item by the bytes of the name that it gave (G224)
    if (!isOfServer(user)) record.name = record.name.normalize('NFC')
    record.name = await freeNameOf(db, record)
    if (record.is_folder) {
        record.mime_type = ''
        record.size = 0
    } else record.mime_type = mimeOf(record.name, record.mime_type ?? '')
    record.is_template = isTemplate(record.name, Boolean(record.is_folder))
})

const CHANGES_UPDATED = ['name', 'parent', 'file', 'description'] as const

interface Change {
    record: Written & { name: string }
    old: Written & { is_folder?: boolean }
    user: { id: string; session: { kind: string } } | null
    byUser: boolean
}

const isMove = ({ record, old }: Change) => (record.parent || null) !== (old.parent || null)
const isRestore = ({ record, old }: Change) => Boolean(old.trashed_at) && !record.trashed_at

/**
 * A guest with no row of a level moves an item only to a folder with an editor share, never to the root, also an item
 * that they own. Each move of a person comes here: a client write, `drive.moveTree` and a WebDAV MOVE
 */
async function requireSharedTarget(db: Tx, userId: string, parent: string | null | undefined) {
    if ((await packageGrantOf(db, { id: userId }, 'drive')) !== 'shared') return
    if (!(await mayChange(db, userId, parent))) throw noFolder()
}

async function checkMove(db: Tx, change: Change) {
    const { record, old, user, byUser } = change
    if (byUser) {
        // With no caller, nothing says who writes
        if (user === null) throw noFolder()
        if (record.parent) await requireFolder(db, user.id, record.parent)
        await requireSharedTarget(db, user.id, record.parent)
    }
    // For each authority: no code may detach a tree
    if (record.parent) await placeOf(db, record.parent, { moved: record.id })
    if (!byUser || user === null) return
    await keepInTree(db, user.id, record, old)
    if (isOfServer(user)) return
    if (record.parent && (await isInTrash(db, record.parent))) throw folderInTrash()
    // The owner takes an item out of a folder in the trash only with a restore
    if (isRestore(change) || isOwnRoot(old) || !old.parent) return
    if (await isInTrash(db, old.parent)) throw itemInTrash()
}

/** The trash fields of a write, as the server keeps them. */
async function giveMarks(db: Tx, change: Change) {
    const { record, old, user, byUser } = change
    if (isRestore(change)) {
        record.trashed_root = null
        if (record.parent && (await isInTrash(db, record.parent))) throw folderInTrash()
        // Also for server code: `drive.restore` writes with full authority
        if (old.attached_to && (await isInTrash(db, old.attached_to))) throw folderInTrash()
    } else if (record.trashed_at && record.trashed_at !== old.trashed_at) {
        if (isOwnRoot(old)) {
            record.trashed_at = old.trashed_at
            return
        }
        const above = old.attached_to || record.parent
        if (byUser && above && (await isInTrash(db, above))) {
            if (!isOfServer(user)) throw itemInTrash()
            // The walk of `dav` marks the items below a deleted folder, as the user. They are of that folder
            record.trashed_root = (await placeOf(db, above, { viaDocument: true })).trashRoot
            return
        }
        record.trashed_root = null
        // The time of the server, not that of a client. `dav` gives the time of the server already, and its walk stops when
        // the folder has another one. The value 1 is the mark of a WebDAV copy
        if (byUser && !isOfServer(user)) record.trashed_at = Date.now()
    } else if (isMove(change) && old.trashed_root) {
        // A mark that a job did not take off yet
        record.trashed_at = null
        record.trashed_root = null
    }
}

// A `before` hook and not `beforeCommit`: it sees the tree as it is before this move, also after other moves of the same
// write. At the end of a write, two moves can each look correct
hooks.before('drive/items', 'update', async ({ record, old, user, authority, db }) => {
    const byUser = authority === 'user'
    const change = { record, old, user, byUser }
    const isMoved = isMove(change)
    if (isMoved) await checkMove(db, change)
    await giveMarks(db, change)

    // Only a new name, so a write of another field keeps the bytes, and an old item keeps a name that is refused now
    if (record.name !== old.name) requireName(record.name, user)
    if (record.name !== old.name && !isOfServer(user)) record.name = record.name.normalize('NFC')
    // A restore too: another item can have the name now
    if (isMoved || isRestore(change) || record.name !== old.name) {
        record.name = await freeNameOf(db, record)
    }
    // After the free name
    record.is_template = isTemplate(record.name, Boolean(old.is_folder))
    if (byUser) {
        const changed = CHANGES_UPDATED.some(field => (record[field] ?? '') !== (old[field] ?? ''))
        record.created_at = old.created_at
        record.updated = changed ? Date.now() : old.updated
    }
})

// The delete rule looks only at the row that the write names, and the cascade takes all below it with no check. A user
// deletes only when `dav` rolls back a copy, which goes from the bottom up, so a row with something below it stays.
// Not a guard: a guard reads as the user, who may not see that row. The delete of `trash.ts` has full authority
hooks.before('drive/items', 'delete', async ({ record, authority, db }) => {
    if (authority !== 'user') return
    for (const link of ['parent', 'attached_to'] as const) {
        const below = await db.find('drive/items', {
            where: { [link]: { _eq: record.id } },
            fields: [] as const,
            limit: 1,
        })
        if (below.length > 0) throw reject('item_not_empty', 'This still holds files.')
    }
})

// Here and not in a guard: a guard reads as the user, who cannot see that another user is disabled
hooks.before('drive/shares', 'create', async ({ record, user, authority, db }) => {
    // A share of an item with nothing below it is done at once. Else `drive.spread-tree` says when it is
    record.spread_at = (await hasChildren(db, record.item)) ? null : Date.now()
    if (authority !== 'user') return
    const item = await db.get('drive/items', record.item, { fields: ['owner'] as const })
    const writer = user?.id ?? item?.owner
    record.created_by = writer ?? null
    // The create rule refuses each other writer. A refusal here would tell them about the item
    if (item === null || item.owner !== writer) return
    if (!isOfServer(user) && (await isInTrash(db, record.item))) {
        throw reject('item_in_trash', 'You cannot share a file that is in the trash.')
    }
    if (!record.user) return
    if (record.user === item.owner) {
        throw reject('share_with_owner', 'This person owns the file already.', { field: 'user' })
    }
    const fields = ['disabled', 'deleted'] as const
    const person = await db.get('users', record.user, { fields })
    // One answer for an unknown, a deleted and a disabled person
    if (person === null || person.disabled !== false || person.deleted !== false) {
        throw reject('share_disabled_user', 'This person cannot get a share.', { field: 'user' })
    }
})

/**
 * An item below the folder of this person, at any depth, has another owner. `treeOwner` owns the tree that holds the
 * folder now.
 */
async function holdsOthers(db: Tx, folderId: string, ownerId: string, treeOwner: string) {
    // In an own tree, each item of another person has a row with this person as the owner of the tree, or is below an
    // item that has one. So the question starts at those rows and needs no walk of the folder
    if (treeOwner === ownerId) {
        return hasOwnerRows(db, ownerId, folderId, { attachedToo: false })
    }
    // Raw SQL: it only reads. `UNION`, so the walk also ends in a loop of folders. In the tree of another person, each
    // item of the folder has a row that the move takes away, so the walk needs no more items than the bound of a move
    const most = MOST_SHARED_IN_A_MOVE
    const [found] = await db.sql<{ n: number; others: number }>`WITH RECURSIVE below(id, owner) AS (
            SELECT id, owner FROM drive_items WHERE parent = ${folderId}
            UNION
            SELECT i.id, i.owner FROM below CROSS JOIN drive_items AS i INDEXED BY "ix_drive_items:parent,name" ON i.parent = below.id
        )
        SELECT count(*) AS n, COALESCE(max(owner != ${ownerId}), 0) AS others
        FROM (SELECT owner FROM below LIMIT ${most + 1})`
    if (found?.others) return true
    if (Number(found?.n) > most) throw tooMany('move', most)
    return false
}

/**
 * A move keeps an item in the tree of its owner: only the owner of the item takes it to the tree of another person, and
 * a folder goes there only with items of that owner.
 */
async function keepInTree(
    db: Tx,
    userId: string,
    item: { id: string; parent?: string | null },
    old: { owner: string; parent?: string | null; is_folder?: boolean }
) {
    // An item in the root is the top of its own tree
    const before = await ownerOfRows(db, old.parent, old.owner)
    const after = await ownerOfRows(db, item.parent, old.owner)
    if (userId !== old.owner) {
        // The root is a tree of the item owner, which only that person chooses
        if (!item.parent || after !== before) throw noFolder()
    } else if (old.is_folder && after !== before) {
        if (await holdsOthers(db, item.id, userId, before)) {
            throw reject(
                'folder_has_others_items',
                'This folder has files of other people. Move them out first.',
                { field: 'parent' }
            )
        }
    }
}

interface Written {
    id: string
    owner: string
    parent?: string | null
    attached_to?: string | null
    trashed_at?: number | null
    trashed_root?: string | null
}

const isOwnRoot = (item: Written) => Boolean(item.trashed_at) && !item.trashed_root

/** What the new items of one write take from the item above them, read one time for all of them. */
type Sources = Map<string, { place: Place; rights: readonly Right[] }>

/**
 * The rows of a new item: those of its folder, or of its document for an attached file, which no row lets anybody write.
 * The items of this write that are below it take them from `sources`, before they are in the database.
 */
async function inherit(db: Tx, item: Written, sources: Sources): Promise<Row[]> {
    const source = item.attached_to || item.parent
    if (!source) return []
    const above = sources.get(source) ?? {
        place: await placeOf(db, source, { viaDocument: true }),
        rights: await grantsOf(db, source),
    }
    sources.set(source, above)
    // Server code can make an item that is in the trash by itself (the mark of a WebDAV copy)
    const place = isOwnRoot(item) ? { ...above.place, trashRoot: item.id } : above.place
    const rows = rightsFor(item, place, above.rights, [])
    sources.set(item.id, { place, rights: rows })
    return rows
}

const isFixed = () => reject('field_fixed', 'You cannot change this.', { field: 'trashed_at' })

/** Refuses a move or a move to the trash as the write itself does, and changes nothing. */
export async function checkWrite(
    db: Tx,
    userId: string,
    old: Written & { name: string; is_folder?: boolean },
    parent: string | null | undefined
) {
    // With `parent` left out, the write is a move to the trash
    if (parent === undefined) {
        const above = old.attached_to || old.parent
        if (above && (await isInTrash(db, above))) throw itemInTrash()
        if (old.trashed_at === 1) throw isFixed()
        return
    }
    const record = { ...old, parent }
    // The owner of the session does not matter here: a screen is not server code
    await checkMove(db, { record, old, byUser: true, user: { id: userId, session: { kind: '' } } })
}

/** What the changes of one write share. */
interface Write {
    /** The folder that each moved item was in before the write */
    oldParents: ReadonlyMap<string, string | null>
    /** Null when no person writes: then the write has no bound */
    changed: Changed | null
}

/**
 * The owner of the tree that held the folder `parent` before the write. Another move of this write can have taken that
 * folder, or one above it, to another tree.
 */
async function ownerBefore(db: Tx, parent: string, { oldParents }: Write, own: string) {
    // The one moved item is not above its old folder
    if (oldParents.size <= 1) return ownerOfRows(db, parent, own)
    const seen = new Set<string>()
    let id = parent
    while (!seen.has(id)) {
        seen.add(id)
        const folder = await db.get('drive/items', id, { fields: ['owner', 'parent'] as const })
        if (folder === null) break
        const above = oldParents.has(id) ? oldParents.get(id) : folder.parent
        if (!above) return folder.owner
        id = above
    }
    return own
}

/** The rows and the jobs of a move, a move to the trash or a restore. */
async function follow(db: Tx, item: Written, old: Written, write: Write) {
    // The rights of an attached file come from its document, and a move does not change them
    const isMoved = !old.attached_to && (item.parent || null) !== (old.parent || null)
    const isMarked =
        Boolean(old.trashed_at) !== Boolean(item.trashed_at) || isOwnRoot(old) !== isOwnRoot(item)
    if (!isMoved && !isMarked) return
    // A mark of the folder above (the walk of `dav`): the write of that folder did the rows of all below it
    if (!isMoved && !old.trashed_at && item.trashed_root) return

    const place = await placeOfWritten(db, item)
    let isNewTree = false
    if (isMoved) {
        const after = place.owner ?? item.owner
        const before = old.parent
            ? await ownerBefore(db, old.parent, write, item.owner)
            : item.owner
        isNewTree = before !== after
        await takeRights(db, item.id, item.parent ?? '', { before, after }, write.changed)
        const above = item.parent ? await grantsOf(db, item.parent) : []
        await giveRights(db, item, place, above)
    }
    // Also for each move: a restore above may not have reached this item yet, and its job does not find it after the
    // move. The job below shows the items under it
    if (place.trashRoot) await hideTree(db, item.id, isMarked ? write.changed : null)
    else await showItem(db, item.id)

    if (!(await hasChildren(db, item.id))) return
    await enqueueMarks(item.id)
    // With a new owner of the tree, an item below can need the row of that owner when this item needs none
    if (isMoved && (isNewTree || (await grantsOf(db, item.id)).length > 0)) {
        await enqueueSpread(item.id)
    }
}

const oldParentsOf = (items: Iterable<Written>) =>
    new Map(Array.from(items, item => [item.id, item.parent || null]))

/**
 * The work that the hook of the commit does for each changed item, for `drive.moveTree`, which does it in its own
 * transaction. `olds` are the items before their writes, which were all moves to `parent`, or with a null `parent` all
 * moves to the trash. A mark of each item tells the hook that the work is done.
 */
export async function followNow(db: Tx, olds: readonly ListItem[], parent: string | null) {
    const write: Write = { oldParents: oldParentsOf(olds), changed: null }
    const before = new Map(olds.map(old => [old.id, old]))
    const items = await itemsOf(db, [...before.keys()])
    // All items with nothing below in one step, and each other one as the hook does it
    const leaves = await leavesOf(db, items)
    if (parent === null) await hideLeaves(db, leaves)
    else await moveLeaves(db, leaves, parent)
    const done = new Set(leaves.map(item => item.id))
    const marks: object[] = []
    for (const item of items) {
        const old = before.get(item.id)
        if (old === undefined) continue
        if (!done.has(item.id)) await follow(db, item, old, write)
        marks.push({
            id: newId(),
            item: item.id,
            parent: item.parent || '',
            old_parent: old.parent || '',
            trashed_at: item.trashed_at || null,
        })
    }
    // Raw SQL, one statement: it skips the validation of `drive/tree_marks`, which has no hook. Each row is a copy of a
    // validated item
    await db.sql`INSERT INTO drive_tree_marks (id, item, parent, old_parent, trashed_at)
        SELECT value ->> 'id', value ->> 'item', value ->> 'parent', value ->> 'old_parent', value ->> 'trashed_at'
        FROM json_each(${JSON.stringify(marks)})`
}

/**
 * The marks of `followNow`, which this takes away. It checks the rows of the marked items themselves: an item with a
 * row that its folder does not give gets no mark here, so the hook does its full work.
 */
async function takeMarks(db: Tx) {
    const marks = await db.find('drive/tree_marks', {
        fields: ['item', 'parent', 'old_parent', 'trashed_at'] as const,
        limit: MOST_ITEMS_IN_A_TREE_WRITE,
    })
    const done = new Map(marks.map(mark => [mark.item, mark]))
    if (marks.length === 0) return done
    // Raw SQL: it only reads. One statement for all items: the hook has little time
    const kept = await db.sql<{
        item: string
    }>`SELECT DISTINCT m.item AS item FROM drive_tree_marks AS m
        CROSS JOIN drive_items AS i ON i.id = m.item
        CROSS JOIN drive_access AS a ON a.item = m.item
        CROSS JOIN drive_shares AS s ON s.id = a.share
        WHERE s.item != m.item AND NOT EXISTS (
            SELECT 1 FROM drive_access AS p WHERE p.item = i.parent AND p.share = a.share
        )`
    for (const { item } of kept) done.delete(item)
    // Raw SQL: as in `hideTree`, for the rows of the items themselves
    await db.sql`UPDATE drive_access SET hidden = 1 WHERE hidden = 0 AND item IN
        (SELECT item FROM drive_tree_marks WHERE trashed_at IS NOT NULL)`
    // No mark outlives its transaction. Raw SQL: the rows are only marks of server code
    await db.sql`DELETE FROM drive_tree_marks`
    return done
}

type Mark = Awaited<ReturnType<typeof takeMarks>> extends Map<string, infer M> ? M : never

/** The mark is of this change. With another state, the write does its full work. */
const isDone = (mark: Mark | undefined, item: Written, old: Written) =>
    mark !== undefined &&
    !item.trashed_root &&
    (mark.trashed_at || null) === (item.trashed_at || null) &&
    (mark.parent || '') === (item.parent || '') &&
    (mark.old_parent || '') === (old.parent || '')

// In the order of the changes, so a folder has its rows before an item of the same write reads them
hooks.beforeCommit('drive/items', async ({ changes, user, db }) => {
    const sources: Sources = new Map()
    let added: Row[] = []
    // One write can change an item two times. Its rows follow one time, from the state before the write to the last one
    const before = new Map<string, Written>()
    const last = new Map<string, unknown>()
    const oldParents = new Map<string, string | null>()
    // An item that the write deletes too needs no row: its rows go with it
    const gone = new Set<string>()
    for (const { record, old } of changes) if (record === null) gone.add(String(old?.id))
    for (const change of changes) {
        const { record, old } = change
        if (record === null || old === null) continue
        if (!before.has(record.id)) before.set(record.id, old)
        last.set(record.id, change)
        const first = before.get(record.id)
        if (first && (first.parent || null) !== (record.parent || null)) {
            oldParents.set(record.id, first.parent || null)
        }
    }
    // A write that changes no folder and no trash state has no mark to read
    const ofTree = changes.flatMap(({ record, old }) =>
        record && old && (record.parent !== old.parent || record.trashed_at !== old.trashed_at)
            ? [record.id]
            : []
    )
    const isOfTree = ofTree.length > 0
    const done: Awaited<ReturnType<typeof takeMarks>> = isOfTree ? await takeMarks(db) : new Map()
    const write: Write = { oldParents, changed: user !== null ? { lost: 0, hidden: 0 } : null }
    for (const change of changes) {
        const { record, old } = change
        if (record === null || gone.has(record.id)) continue
        if (old === null) added.push(...(await inherit(db, record, sources)))
        else if (last.get(record.id) === change) {
            const first = before.get(record.id) ?? old
            if (isDone(done.get(record.id), record, first)) continue
            // The move reads the rows of the new items before it
            await insertRights(db, added)
            added = []
            await follow(db, record, first, write)
            // The move or the trash of one item changes what the items below take
            sources.clear()
        }
    }
    await insertRights(db, added)
    // After all rows, also those that `followNow` wrote for `drive.moveTree`
    if (isOfTree) await updateGuestsOfTree(db, ofTree)
})

hooks.beforeCommit('drive/shares', async ({ changes, db }) => {
    // The rows of all new roles of this write, as the hooks of one write share their time
    let changed = 0
    for (const { operation, record, old } of changes) {
        // A delete needs nothing: the rows of the share go with it
        if (record === null) continue
        const { id, item, user, group_id, role, spread_at } = record
        if (operation === 'create') {
            const hidden = await isInTrash(db, item)
            await db.create('drive/access', {
                item,
                share: id,
                user,
                group_id,
                hidden,
                ...roleRow(role),
            })
            // The items below get their rows in parts. The `before` hook of the share ran before the rest of the write, so
            // only now are the items below the ones that the write leaves there
            const isDone = !(await hasChildren(db, item))
            if (isDone !== Boolean(spread_at)) {
                await db.update('drive/shares', id, { spread_at: isDone ? Date.now() : null })
            }
            if (!isDone) await enqueueSpread(item, id)
        } else if (role !== old?.role) {
            const most = MOST_SHARED_IN_A_ROLE_CHANGE
            // Raw SQL: it only reads, and stops one row above the bound
            const [found] = await db.sql<{ n: number }>`SELECT count(*) AS n FROM (
                    SELECT 1 FROM drive_access WHERE share = ${id} LIMIT ${most + 1}
                )`
            changed += Number(found?.n)
            if (changed > most) throw reject('too_many_shared_items', roleChangeTooLarge)
            const { can_write } = roleRow(role)
            // Raw SQL: the share can have a row for each item of a large folder. It skips the checks and the hooks of
            // `drive/access`. This is safe: the two values come from the share, which was validated, and
            // `drive/access` has no hook. A row that an attached file takes from its document never changes. The row of
            // a share on the attached file itself takes the role of the share
            await db.sql`UPDATE drive_access SET role = ${role}, can_write = ${can_write}
                WHERE share = ${id} AND (item = ${item} OR item NOT IN (
                    SELECT id FROM drive_items WHERE attached_to IS NOT NULL AND attached_to != ''
                ))`
        }
    }
})
