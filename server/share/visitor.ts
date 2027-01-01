// Who a signed-in visitor of a link is: the page of the link sends a person with an own right to the app
import { routes } from 'ferrobase:server'
import { packageAccessOf } from '@tinycld/core/server/pkgaccess'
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
        // With no access to the package, the app shows nothing of the item
        const level = await packageAccessOf(db, user, 'drive')
        const role = level === 'none' ? null : await roleOn(db, user, link.target)
        return Response.json({ kind: shareVisitorKind(user, role), role })
    })
})
