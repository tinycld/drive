// "Files shared with you": one notification for a new share with a person, and none for a share with a group
import { hooks, jobs, log, newId, push } from 'ferrobase:server'
import { bindNotifications } from '@tinycld/core/server/notify'
import { provideNotificationKinds } from '@tinycld/core/server/notify/registry'
import { z } from 'zod'
import { roleOn } from './access'

const TYPE = 'drive_file_shared'
const NOTIFY = 'drive.notify-shares'
// The shares of one run
const SHARES_AT_ONCE = 50
// A payload has at most 256 KiB, and an id takes 29 bytes of it
const IDS_AT_MOST = 5_000

provideNotificationKinds('drive', [
    {
        type: TYPE,
        package: 'drive',
        access: 'record',
        isMutable: true,
        canRead: async (reader, { id }, db) => (await roleOn(db, reader, id)) !== null,
    },
])

const { notifyUsers } = bindNotifications({ jobs, log, newId, push }, 'drive')

const notifyArgs = z.object({ ids: z.array(z.string().min(1)).min(1) })

hooks.beforeCommit('drive/shares', async ({ changes, user }) => {
    // A seed and a job tell nobody
    if (user === null) return
    const ids: string[] = []
    for (const { record, old } of changes) {
        if (old === null && record?.user && record.user !== record.created_by) ids.push(record.id)
    }
    for (let at = 0; at < ids.length; at += IDS_AT_MOST) {
        await jobs.enqueue(NOTIFY, { ids: ids.slice(at, at + IDS_AT_MOST) })
    }
})

jobs.define<z.infer<typeof notifyArgs>>(NOTIFY, async ({ payload, db }) => {
    const { ids } = notifyArgs.parse(payload)
    for (const id of ids.slice(0, SHARES_AT_ONCE)) {
        const share = await db.get('drive/shares', id, { fields: ['item', 'user'] as const })
        if (!share?.user) continue
        const item = await db.get('drive/items', share.item, {
            fields: ['name', 'is_folder'] as const,
        })
        if (item === null) continue
        const path = item.is_folder
            ? `/a/drive/folder/${share.item}`
            : `/a/drive?file=${share.item}&preview=1`
        const title = `File shared with you: ${item.name}`
        const record = { collection: 'drive/items', id: share.item }
        // The key: a run again sends nothing a second time
        await notifyUsers([share.user], { type: TYPE, title, path, record }, { key: `share:${id}` })
    }
    const rest = ids.slice(SHARES_AT_ONCE)
    if (rest.length > 0) await jobs.enqueue(NOTIFY, { ids: rest })
})
