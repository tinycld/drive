// The way of each public route of a link: its limits, the check of the link, then the work of the route
import { kv, type RouteContext, tokens } from 'ferrobase:server'
import { SHARE_LIMITS } from '@tinycld/core/server/sharing/downloads'
import type { CheckedShareLink } from '@tinycld/core/server/sharing/link'
import { answerShareRequest } from '@tinycld/core/server/sharing/request'
import { checkShareSession, shareTokenOf } from '@tinycld/core/server/sharing/session'
import { findLinkIn } from './find'

export const SCOPE = 'drive'

type PublicContext = RouteContext<true>

export const serverOf = (ctx: Pick<PublicContext, 'admin' | 'client'>) => ({
    db: ctx.admin.db,
    kv,
    client: ctx.client,
})

/** The answer of core for a token with no link, so that a visitor cannot tell the two apart. */
export const notFound = () =>
    Response.json(
        { error: { code: 'link_not_found', message: 'This link does not exist.' } },
        { status: 404 }
    )

/** Null for a body that is not JSON, which zod then refuses. */
export const bodyOf = (request: Request): Promise<unknown> => request.json().catch(() => null)

/**
 * Runs `run` for an open session, with the limit of an opening and a read (`SHARE_LIMITS.link`: 60 a minute for one
 * network on one link). A page of a link reads again only at its return and at the end of an address.
 */
export function withSession(
    request: Request,
    ctx: PublicContext,
    run: (link: CheckedShareLink) => Promise<Response>
) {
    const session = shareTokenOf(request) ?? ''
    const check = () => checkShareSession({ tokens }, SCOPE, session, findLinkIn(ctx.admin.db))
    return answerShareRequest(serverOf(ctx), SHARE_LIMITS.link, check, ({ link }) => run(link))
}
