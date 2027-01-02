import {
    and,
    bool,
    type CollectionDefinition,
    collection,
    date,
    defineSchema,
    enumOf,
    eq,
    exists,
    type FieldRef,
    file,
    inList,
    int,
    json,
    or,
    peerCollection,
    relation,
    session,
    text,
    user,
} from '@ferrobase/client/schema'
import { canReadItem, canWriteItem } from './schema/drive-rules'
import { mayReadPackage } from './schema/package-level'
import { throughGroup } from './schema/through-group'
import { COPY_MARK } from './shared/copy-mark'
import type { VersionEditor } from './shared/retention'
import { ITEM_ROLES, SHARE_ROLES } from './shared/roles'

// No client writes the field. A field rule looks only at a value that a client sends: a hook can give one
const ofServer = { write: () => or() }

const notGuest = () => inList(user.role, ['owner', 'admin', 'member'])

const levels = peerCollection('core/org_pkg_access', ['user', 'pkg', 'access'])

const THUMBS = ['400x0', '96x96']
const PREVIEW_BYTES = 5 * 1024 * 1024
const BODY_BYTES = 1024 * 1024
const LABEL_BYTES = 2_000
const NAME_BYTES = 2_000

const itemFields = {
    name: text({ required: true, maxBytes: NAME_BYTES }),
    is_folder: bool({ required: true, default: false }),
    mime_type: text(),
    // From the name (`shared/template-naming.ts`)
    is_template: bool({ required: true, default: false }),
    parent: relation('items', { onDelete: 'cascade' }),
    // The document that holds this file, such as an image in a text
    attached_to: relation('items', { onDelete: 'cascade' }),
    // Who pays the storage and decides the access
    owner: relation('users', { required: true, offboard: 'reassign' }),
    // Who made the item. It never changes
    created_by: relation('users', { onDelete: 'setNull' }),
    // No `maxBytes`: the size of an upload is the setting of the server admin
    file: file({ thumbs: THUMBS }),
    // The picture of the first page, which the server makes from the content of a user
    preview: file({ thumbs: THUMBS, maxBytes: PREVIEW_BYTES }),
    size: int({ required: true, default: 0 }),
    description: text(),
    // Empty: the setting of the organization
    auto_versions: enumOf(['on', 'off']),
    trashed_at: date(),
    // The folder that took this item to the trash
    trashed_root: relation('items', { onDelete: 'setNull' }),
    created_at: date(),
    updated: date(),
}

/**
 * An item of a WebDAV copy that runs, for the file client that makes it. The copy of a guest has the owner of the tree,
 * and the rows of `drive/access` of a copy are hidden, so its maker reaches it by this. An owner of an own copy too
 */
const ofOwnCopy = (row: {
    trashed_at: FieldRef<'ordered' | 'equality', number>
    created_by: FieldRef<'ordered' | 'equality', string>
}) => and(eq(row.trashed_at, COPY_MARK), eq(row.created_by, user.id), eq(session.kind, 'server'))

// The first `never`: no field has a read rule. With the default, each field of a row is optional. The last parameter has
// the fields of the search: without it, a client cannot search the collection
const items: CollectionDefinition<typeof itemFields, never, never, 'name' | 'description'> =
    collection({
        fields: itemFields,
        // Not unique: an item in the trash keeps its name
        indexes: [
            { fields: ['owner', 'size'] },
            { fields: ['parent', 'name'] },
            { fields: ['owner', 'parent', 'name'] },
            { fields: ['attached_to'] },
            { fields: ['trashed_root'] },
            { fields: ['owner', 'trashed_at'] },
            { fields: ['updated'] },
            { fields: ['is_template', 'mime_type', 'name'] },
        ],
        search: { fields: ['name', 'description'], analyzer: 'words' },
        rules: {
            read: row =>
                and(
                    or(
                        eq(row.owner, user.id),
                        exists(access, a =>
                            and(eq(a.item, row.id), eq(a.user, user.id), eq(a.hidden, false))
                        ),
                        throughGroup(access, a => and(eq(a.item, row.id), eq(a.hidden, false))),
                        ofOwnCopy(row)
                    ),
                    mayReadPackage('drive')
                ),
            // `server/access-rows.ts` checks the right to write the parent and the document. A guest with no row of a level
            // creates only below an editor share (`server/guest-share.ts`). The client of a guest sends the own id as the
            // owner, and the server then gives the item to the owner of the tree
            create: row =>
                and(
                    eq(row.owner, user.id),
                    or(
                        notGuest(),
                        exists(levels, l =>
                            and(eq(l.user, user.id), eq(l.pkg, 'drive'), eq(l.access, 'full'))
                        ),
                        exists(access, a =>
                            and(eq(a.item, row.parent), eq(a.user, user.id), eq(a.can_write, true))
                        ),
                        exists(access, a =>
                            and(
                                eq(a.item, row.attached_to),
                                eq(a.user, user.id),
                                eq(a.can_write, true)
                            )
                        )
                    )
                ),
            update: row =>
                or(
                    eq(row.owner, user.id),
                    exists(access, a =>
                        and(
                            eq(a.item, row.id),
                            eq(a.user, user.id),
                            eq(a.can_write, true),
                            eq(a.hidden, false)
                        )
                    ),
                    throughGroup(access, a =>
                        and(eq(a.item, row.id), eq(a.can_write, true), eq(a.hidden, false))
                    ),
                    // `dav` takes the mark off its copy. The rows of `drive/access` are still hidden at that time, and the
                    // copy of a guest has the owner of the tree
                    and(
                        eq(session.kind, 'server'),
                        eq(row.created_by, user.id),
                        exists(access, a =>
                            and(eq(a.item, row.id), eq(a.user, user.id), eq(a.can_write, true))
                        )
                    )
                ),
            // No client deletes an item: a delete takes all below it with it, also the items of other people. The server
            // deletes. Only `dav` deletes as the user: the rows of a copy that failed (`server/access-rows.ts`)
            delete: row => ofOwnCopy(row),
        },
        // `owner` and `attached_to` come with the create, so `server/guards.ts` holds them after it
        fieldRules: {
            created_by: ofServer,
            trashed_root: ofServer,
            preview: ofServer,
            is_template: ofServer,
        },
    })

const ownsItem = (item: FieldRef<'ordered' | 'equality', string>) =>
    exists(items, i => and(eq(i.id, item), eq(i.owner, user.id)))

// The user owns the topmost folder above the item
const ownsTree = (item: FieldRef<'ordered' | 'equality', string>) =>
    exists(access, a =>
        and(eq(a.item, item), eq(a.user, user.id), eq(a.role, 'owner'), eq(a.hidden, false))
    )

const shares = collection({
    fields: {
        item: relation('items', { required: true, onDelete: 'cascade' }),
        // One of `user` and `group_id` (`server/guards.ts`)
        user: relation('users', { onDelete: 'cascade' }),
        group_id: relation('user_groups', { onDelete: 'cascade' }),
        role: enumOf(SHARE_ROLES, { required: true }),
        created_by: relation('users', { onDelete: 'setNull' }),
        // When the share reached all items below its item. Null while `drive.spread-tree` works on it, and for good when
        // that job failed
        spread_at: date(),
    },
    indexes: [
        { fields: ['item', 'user'], unique: true },
        { fields: ['item', 'group_id'], unique: true },
        { fields: ['user'] },
        { fields: ['group_id'] },
    ],
    rules: {
        // A member of the group of a share reads it: "Shared with me" lists by the shares
        read: row =>
            and(
                or(
                    ownsItem(row.item),
                    ownsTree(row.item),
                    eq(row.user, user.id),
                    throughGroup(row.group_id)
                ),
                mayReadPackage('drive')
            ),
        create: row => and(notGuest(), ownsItem(row.item)),
        update: row => and(notGuest(), or(ownsItem(row.item), ownsTree(row.item))),
        // The person of a share can leave
        delete: row => or(ownsItem(row.item), ownsTree(row.item), eq(row.user, user.id)),
    },
    fieldRules: { created_by: ofServer, spread_at: ofServer },
})

// Who can reach each item. Only the server writes it (`server/access-rows.ts`)
const accessFields = {
    item: relation('items', { required: true, onDelete: 'cascade' }),
    // The share that gave the row. The end of the share ends the row
    share: relation('shares', { onDelete: 'cascade' }),
    user: relation('users', { onDelete: 'cascade' }),
    group_id: relation('user_groups', { onDelete: 'cascade' }),
    role: enumOf(ITEM_ROLES, { required: true }),
    can_write: bool({ required: true, default: false }),
    // The row gives nothing, such as for an item in the trash. The owner of the item needs no row
    hidden: bool({ required: true, default: false }),
}

const access: CollectionDefinition<typeof accessFields, never> = collection({
    fields: accessFields,
    indexes: [
        { fields: ['user', 'item'] },
        // The rows of a person as the owner of a tree (`share` empty), apart from those that shares give
        { fields: ['user', 'share'] },
        { fields: ['item', 'share'], unique: true },
        { fields: ['share'] },
        { fields: ['group_id'] },
    ],
    rules: {
        // A member of a group reads its rows: a screen then knows if the user can write into a folder
        read: row =>
            and(
                or(eq(row.user, user.id), ownsItem(row.item), throughGroup(row.group_id)),
                mayReadPackage('drive')
            ),
    },
})

const item_state = collection({
    fields: {
        item: relation('items', { required: true, onDelete: 'cascade' }),
        user: relation('users', { required: true, onDelete: 'cascade' }),
        is_starred: bool({ required: true, default: false }),
        last_viewed_at: date(),
    },
    indexes: [
        { fields: ['user', 'item'], unique: true },
        { fields: ['item'] },
        { fields: ['user', 'last_viewed_at'] },
    ],
    rules: {
        read: row => and(eq(row.user, user.id), mayReadPackage('drive')),
        create: row => and(eq(row.user, user.id), canReadItem(row.item)),
        update: row => eq(row.user, user.id),
        delete: row => eq(row.user, user.id),
    },
})

const versions = collection({
    fields: {
        item: relation('items', { required: true, onDelete: 'cascade' }),
        number: int({ required: true }),
        file: file({ required: true }),
        // The editor state of a document, beside its file
        state: file(),
        size: int({ required: true, default: 0 }),
        mime_type: text(),
        source: enumOf(['upload', 'user', 'auto'], { required: true }),
        label: text({ maxBytes: LABEL_BYTES }),
        // Who pays the storage
        owner: relation('users', { required: true, offboard: 'reassign' }),
        created_by: relation('users', { onDelete: 'setNull' }),
        editors: json<VersionEditor[]>(),
        created_at: date({ required: true }),
        // The id of the file that the content came from, so that a job that runs again makes no second version
        source_file: text(),
    },
    indexes: [{ fields: ['item', 'number'], unique: true }, { fields: ['owner', 'size'] }],
    rules: {
        read: row => and(canReadItem(row.item), mayReadPackage('drive')),
        update: row => canWriteItem(row.item),
        delete: row => ownsItem(row.item),
    },
    // A client changes only `label`
    fieldRules: {
        item: ofServer,
        number: ofServer,
        file: ofServer,
        state: ofServer,
        size: ofServer,
        mime_type: ofServer,
        source: ofServer,
        owner: ofServer,
        created_by: ofServer,
        editors: ofServer,
        created_at: ofServer,
        source_file: ofServer,
    },
})

const share_links = collection({
    fields: {
        // The secret of the link. The read rule of the row protects it: a field of a unique index cannot have one
        token: text({ required: true }),
        role: enumOf(SHARE_ROLES, { required: true }),
        is_active: bool({ required: true }),
        expires_at: date(),
        item: relation('items', { required: true, onDelete: 'cascade' }),
        // Who made the link. It never changes
        created_by: relation('users', { required: true, onDelete: 'restrict' }),
        // Who holds the access and can close the link. It goes to the new owner when this person leaves
        owner: relation('users', { onDelete: 'setNull', offboard: 'reassign' }),
        downloads: int({ required: true, default: 0 }),
        day_downloads: int({ required: true, default: 0 }),
        download_day: text(),
        // The last time that a visitor opened the link
        last_used_at: date(),
    },
    indexes: [
        { fields: ['token'], unique: true },
        { fields: ['item'] },
        { fields: ['created_by'] },
        { fields: ['owner'] },
    ],
    // No client writes a link: it could choose a token that others know
    rules: { read: row => and(notGuest(), ownsItem(row.item), mayReadPackage('drive')) },
})

// The text of a document, for the search. Not a field of the item: sync sends each field of a row
const item_texts = collection({
    fields: {
        item: relation('items', { required: true, onDelete: 'cascade' }),
        body: text({ maxBytes: BODY_BYTES }),
        // The id of the file that the text came from
        file: text(),
    },
    indexes: [{ fields: ['item'], unique: true }],
    search: { fields: ['body'], analyzer: 'words' },
    rules: { read: row => and(canReadItem(row.item), mayReadPackage('drive')) },
})

// Only `server/access-rows.ts` writes it, and only inside one transaction: the row says that the work of one write of an
// item is done, and the hook of the commit deletes it. No rule, so no client reads or writes it. A table and not a field
// of the item: sync sends each field of a row, and a field stays until a second write of the item
const tree_marks = collection({
    fields: {
        item: relation('items', { required: true, onDelete: 'cascade' }),
        // The state of the item after that write, and its folder before it. An empty folder: the root
        parent: text(),
        old_parent: text(),
        trashed_at: date(),
    },
    indexes: [{ fields: ['item'], unique: true }],
    rules: {},
})

export default defineSchema({
    items,
    shares,
    access,
    tree_marks,
    item_state,
    versions,
    share_links,
    item_texts,
})
