import { hooks, reject, rpc } from 'ferrobase:server'
import { guardPackageWrites } from '@tinycld/core/server/pkgaccess'
import { roleOn } from '@tinycld/drive/server/access'

guardPackageWrites({ hooks, reject }, 'drivestub', ['drivestub/comments'])

rpc.define('drivestub.role', (item: string, ctx) =>
    // Full authority, as a job of a peer has. `roleOn` reads only rows of this user
    roleOn(ctx.admin.db, ctx.user, item)
)
