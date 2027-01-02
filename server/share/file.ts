// The GET of the address of a file: an `<img>` or a download sends no session
import { files, type RouteContext, routes, tokens } from 'ferrobase:server'
import { SHARE_LIMITS } from '@tinycld/core/server/sharing/downloads'
import { checkShareFile } from '@tinycld/core/server/sharing/file-ticket'
import type { CheckedShareLink } from '@tinycld/core/server/sharing/link'
import { answerTicketRequest } from '@tinycld/core/server/sharing/request'
import { sharedFileResponse } from '@tinycld/core/server/sharing/shared-file'
import { hasPlace, leasedStream, linkPlaces, takeLease, tooManyStreams } from '../stream-lease'
import { findFileIn, findLinkIn } from './find'
import { SCOPE, serverOf } from './session'

// A smaller file is out in a short time, and one page can show hundreds of them
const LARGE_BYTES = 1024 * 1024

/** True when the GET of a file of `size` bytes would be refused for its place now. */
export async function hasNoPlace(
    link: CheckedShareLink,
    client: RouteContext<true>['client'],
    size: number
) {
    return size > LARGE_BYTES && !(await hasPlace(linkPlaces(link.id, client)))
}

/** The answer of a shared file. A large one holds a place of its link while it runs. */
async function fileResponse(
    { admin, client }: Pick<RouteContext<true>, 'admin' | 'client'>,
    link: CheckedShareLink,
    fileId: string,
    options: Parameters<typeof sharedFileResponse>[2]
) {
    let size = 0
    const get: typeof files.get = async (id, more) => {
        const opened = await files.get(id, more)
        size = opened.file.size
        return opened
    }
    const response = await sharedFileResponse({ files: { ...files, get } }, fileId, options)
    const { body } = response
    if (options.request.method === 'HEAD' || size <= LARGE_BYTES || !body) return response
    const lease = await takeLease(admin.db, linkPlaces(link.id, client))
    if (lease === null) {
        await body.cancel()
        return tooManyStreams()
    }
    const reader = body.getReader()
    const source = { next: () => reader.read(), return: () => reader.cancel() }
    return new Response(leasedStream(source, lease), { headers: response.headers })
}

// The limit is `SHARE_LIMITS.ticket`: one page can show hundreds of pictures (3,000 a minute for one network on one
// link), and only a wrong ticket counts as a guess
routes.get(
    '/share/file',
    (request, ctx) => {
        const { db } = ctx.admin
        const check = () =>
            checkShareFile({ tokens }, SCOPE, request, findLinkIn(db), findFileIn(db))
        return answerTicketRequest(serverOf(ctx), SHARE_LIMITS.ticket, check, checked => {
            const { link, file, use } = checked
            const options = { inline: use === 'view', name: file.name, request }
            return fileResponse(ctx, link, file.id, options)
        })
    },
    // Without `stream`, a download that takes more than 10 s is cut
    { public: true, stream: true }
)
