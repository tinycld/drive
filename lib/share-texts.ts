// What the page of a link says when the server refuses, and when it does not answer

import { FerrobaseError } from '@ferrobase/client'
import { PublicShareError } from '@tinycld/core/client/components/public-share/types'
import { errorToString } from '@tinycld/core/client/lib/errors'
import { QueryRefusal } from '@tinycld/core/client/lib/query-errors'
import { ZIP_BYTES_AT_MOST, ZIP_ENTRIES_AT_MOST, zipTooLarge } from '../shared/limits'

export interface RefusalTexts {
    title: string
    text: string
}

const NOT_OPEN = {
    title: 'Link not available',
    text: 'This link is not open now. Ask the person who sent it.',
}
const NOT_FOUND = {
    title: 'Link not found',
    text: 'This link does not exist, or the file was removed.',
}

// The texts of 410 and 404 are those of the page of one file, which core draws. Each other error is not the end of the
// link, so the page must never say that the link is gone
export function refusalTexts(error: unknown): RefusalTexts {
    if (error instanceof PublicShareError) return error.status === 410 ? NOT_OPEN : NOT_FOUND
    return {
        title: 'Could not open this link',
        text: errorToString(error, 'The server could not answer. Try again in a moment.'),
    }
}

// The text of `tooManyRequests` of core, which names no time. Each limit that answers with it on a route of a link is of
// one minute (`SHARE_LIMITS`). A route of drive with a longer wait has a text of its own
const NO_TIME = 'Too many requests. Try again later.'
const IN_ONE_MINUTE = 'Too many requests. Wait one minute and try again.'

/** `answer`, with the time to wait in the text of a refusal for too many requests. */
export async function timedRefusal<T>(answer: Promise<T>): Promise<T> {
    try {
        return await answer
    } catch (error) {
        // Core gives the refusal of the opening of a link as a `QueryRefusal`, and each one of it is of this limit. A
        // `PublicShareError` is a `QueryRefusal` too
        const isLimit = error instanceof FerrobaseError && error.message === NO_TIME
        const isOfOpening = error instanceof QueryRefusal && !(error instanceof PublicShareError)
        if (isLimit || isOfOpening) {
            throw new FerrobaseError('too_many_requests', IN_ONE_MINUTE)
        }
        throw error
    }
}

/**
 * The text of a zip that is too large, as far as the page knows the folder: its own items, not those of its subfolders.
 * The server refuses the rest at the press. Null when the page knows no reason.
 */
export function zipBoundText(items: readonly { size: number }[], hasMore: boolean): string | null {
    const count = items.length + (hasMore ? 1 : 0)
    if (count > ZIP_ENTRIES_AT_MOST) return zipTooLarge('entries')
    const bytes = items.reduce((sum, item) => sum + item.size, 0)
    return bytes > ZIP_BYTES_AT_MOST ? zipTooLarge('bytes') : null
}
