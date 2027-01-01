// The GET of the address of a file: an `<img>` or a download sends no session
import { files, routes, tokens } from 'ferrobase:server'
import { SHARE_LIMITS } from '@tinycld/core/server/sharing/downloads'
import { checkShareFile } from '@tinycld/core/server/sharing/file-ticket'
import { answerTicketRequest } from '@tinycld/core/server/sharing/request'
import { sharedFileResponse } from '@tinycld/core/server/sharing/shared-file'
import { findFileIn, findLinkIn } from './find'
import { SCOPE, serverOf } from './session'

// The limit is `SHARE_LIMITS.ticket`: one page can show hundreds of pictures (3,000 a minute for one network on one
// link), and only a wrong ticket counts as a guess
routes.get(
    '/share/file',
    (request, ctx) => {
        const { db } = ctx.admin
        const check = () =>
            checkShareFile({ tokens }, SCOPE, request, findLinkIn(db), findFileIn(db))
        return answerTicketRequest(serverOf(ctx), SHARE_LIMITS.ticket, check, ({ file, use }) =>
            sharedFileResponse({ files }, file.id, {
                inline: use === 'view',
                name: file.name,
                request,
            })
        )
    },
    // Without `stream`, a download that takes more than 10 s is cut
    { public: true, stream: true }
)
