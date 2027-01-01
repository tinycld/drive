import { files, hooks, reject, rpc } from 'ferrobase:server'
import { guardPackageWrites } from '@tinycld/core/server/pkgaccess'
import { roleOn } from '@tinycld/drive/server/access'
import { autoVersionsOn, keepVersion, type VersionInput } from '@tinycld/drive/server/versions'

rpc.define('drivestub.keep', (input: VersionInput, ctx) =>
    keepVersion({ db: ctx.admin.db, files }, { ...input, by: ctx.user.id })
)

rpc.define('drivestub.autoOn', (item: string, ctx) => autoVersionsOn(ctx.admin.db, item))

guardPackageWrites({ hooks, reject }, 'drivestub', ['drivestub/comments'])

rpc.define('drivestub.role', (item: string, ctx) =>
    // Full authority, as a job of a peer has. `roleOn` reads only rows of this user
    roleOn(ctx.admin.db, ctx.user, item)
)

// A move as server code makes it for the caller
rpc.define('drivestub.move', async (ask: { item: string; parent: string }, ctx) => {
    await ctx.admin.db.as(ctx.user).update('drive/items', ask.item, { parent: ask.parent })
    return null
})

// The role of another user, as a job reads it. A disabled user can call nothing
rpc.define('drivestub.roleOfUser', (ask: { user: string; item: string }, ctx) =>
    roleOn(ctx.admin.db, { id: ask.user }, ask.item)
)
