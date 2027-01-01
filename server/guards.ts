import { hooks, reject } from 'ferrobase:server'
import { guardPackageWrites } from '@tinycld/core/server/pkgaccess'

guardPackageWrites({ hooks, reject }, 'drive', [
    'drive/items',
    'drive/shares',
    'drive/item_state',
    'drive/versions',
])

// A create gives these fields, and no later write of a client changes them. A field rule cannot say this: it does not
// know a create from an update
function keep(
    values: Readonly<Record<string, unknown>>,
    old: Readonly<Record<string, unknown>> | null,
    fields: readonly string[]
) {
    // With no `old`, the user cannot read the row, and the rules refuse the write
    if (old === null) return
    for (const field of fields) {
        if (field in values && (values[field] || null) !== (old[field] || null)) {
            throw reject('field_fixed', 'You cannot change this.', { field })
        }
    }
}

const folderWithFile = () => reject('folder_with_file', 'A folder has no file.', { field: 'file' })

const fixed = (field: string) => reject('field_fixed', 'You cannot change this.', { field })

// Only server code (WebDAV) marks a running copy with this time, and takes the mark off
const COPY_MARK = 1

hooks.guard('drive/items', 'create', async ({ values, user }) => {
    if (values.is_folder && values.file) throw folderWithFile()
    // A new item is not in the trash
    if (values.trashed_at && user.session.kind !== 'server') throw fixed('trashed_at')
})
// The content of an item. A person gives it with the create, and `drive.replaceFile` changes it, which keeps the old
// content as a version. A direct write would lose that content
const CONTENT = ['file', 'size', 'mime_type']

hooks.guard('drive/items', 'update', async ({ values, old, user }) => {
    // A session of the kind `server` is server code that writes as the user (`db.as(user)`, such as WebDAV). It passes,
    // because its own hook keeps the version
    const isOfServer = user.session.kind === 'server'
    keep(values, old, ['owner', 'attached_to', 'is_folder', ...(isOfServer ? [] : CONTENT)])
    if (old?.is_folder && values.file) throw folderWithFile()
    const ofCopy = values.trashed_at === COPY_MARK || old?.trashed_at === COPY_MARK
    if (!isOfServer && 'trashed_at' in values && ofCopy) throw fixed('trashed_at')
})
hooks.guard('drive/shares', 'update', async ({ values, old }) =>
    keep(values, old, ['item', 'user', 'group_id'])
)
hooks.guard('drive/item_state', 'update', async ({ values, old }) =>
    keep(values, old, ['item', 'user'])
)

hooks.guard('drive/shares', 'create', async ({ values }) => {
    if (Boolean(values.user) === Boolean(values.group_id)) {
        throw reject('share_target', 'Share with one person or with one group.')
    }
})
