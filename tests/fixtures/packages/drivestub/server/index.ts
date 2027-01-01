import { hooks, reject, rpc } from 'ferrobase:server'
import { guardPackageWrites } from '@tinycld/core/server/pkgaccess'
import { roleOn } from '@tinycld/drive/server/access'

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
