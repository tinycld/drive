// Who a signed-in visitor of a link is: the page of the link sends a person with an own right to the app
import { routes } from 'ferrobase:server'
import { SHARE_LIMITS } from '@tinycld/core/server/sharing/downloads'
import { resolveShareLink } from '@tinycld/core/server/sharing/link'
import { answerShareRequest } from '@tinycld/core/server/sharing/request'
import { shareVisitorKind } from '@tinycld/core/server/sharing/visitor'
import { z } from 'zod'
import { roleOn } from '../access'
import { findLinkIn } from './find'
import { bodyOf, serverOf } from './session'

const visitorArgs = z.object({ token: z.string() })

// Not public. The limit is that of an opening (`SHARE_LIMITS.link`), because the request takes a token as an opening does
routes.post('/share/visitor', (request, ctx) => {
    const { db } = ctx.admin
    const { user } = ctx
    const check = async () => {
        const { data } = visitorArgs.safeParse(await bodyOf(request))
        return { link: await resolveShareLink(data?.token ?? '', findLinkIn(db)) }
    }
    return answerShareRequest(serverOf(ctx), SHARE_LIMITS.link, check, async ({ link }) => {
        // The own right, without the link
        const role = await roleOn(db, user, link.target)
        const kind = shareVisitorKind(user, role)
        if (kind === 'visitor' || !role) return Response.json({ kind, role })
        // The page goes to the item in the app, or gives a guest the way there
        const item = await db.get('drive/items', link.target, { fields: ['is_folder'] as const })
        return Response.json({ kind, role, item: link.target, isFolder: Boolean(item?.is_folder) })
    })
})
