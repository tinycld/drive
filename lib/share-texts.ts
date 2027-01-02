// What the page of a link says when the server refuses, and when it does not answer

import { FerrobaseError } from '@ferrobase/client'
import { PublicShareError } from '@tinycld/core/client/components/public-share/types'
import { errorToString } from '@tinycld/core/client/lib/errors'
import { QueryRefusal } from '@tinycld/core/client/lib/query-errors'
import { UserError } from '@tinycld/core/client/lib/user-error'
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
    return { title: 'Could not open this link', text: refusalText(error, NO_ANSWER) }
}

export const NO_CONTENT = 'This file has no content yet.'

export const NO_ANSWER = 'The server could not answer. Try again in a moment.'

/**
 * A refusal of the server with a text for the visitor, such as a file that is gone or too many requests. It is no defect,
 * so the log of queries has no error for it. A form and a download need it as a `UserError`: see `forUser`.
 */
export class RefusedWithText extends QueryRefusal {
    override name = 'RefusedWithText'
}

export function refusalText(error: unknown, fallback: string): string {
    return error instanceof RefusedWithText ? error.message : errorToString(error, fallback)
}

/** `answer`, with a refusal as an error whose text a form or a download shows. */
export async function forUser<T>(answer: Promise<T>): Promise<T> {
    try {
        return await answer
    } catch (error) {
        if (error instanceof RefusedWithText) throw new UserError(error.message)
        throw error
    }
}

// The text of `tooManyRequests` of core, which names no time. Each limit that answers with it on a route of a link is of
// one minute (`SHARE_LIMITS`). A route of drive with a longer wait has a text of its own
const NO_TIME = 'Too many requests. Try again later.'
const IN_ONE_MINUTE = 'Too many requests. Wait one minute and try again.'

// The refusals of the routes of a link that a read or a download can get, beside 404, 410 and too many requests. Each one
// is an answer. Not here: a body that the route cannot read and a server that failed, which are defects
const ANSWERS = new Set(['invalid_token', 'too_many_downloads', 'download_limit', 'zip_too_large'])

/**
 * `answer`, with each refusal that is no defect as a `RefusedWithText`. The one for too many requests says the time to
 * wait.
 */
export async function timedRefusal<T>(answer: Promise<T>): Promise<T> {
    try {
        return await answer
    } catch (error) {
        if (error instanceof FerrobaseError && error.code === 'too_many_requests') {
            const text = error.message === NO_TIME ? IN_ONE_MINUTE : error.message
            throw new RefusedWithText(text)
        }
        if (error instanceof FerrobaseError && ANSWERS.has(error.code)) {
            throw new RefusedWithText(error.message)
        }
        // Core gives the refusal of the opening of a link as a `QueryRefusal`, and each one of it is of this limit. Each
        // other one here is a class of its own
        if (error instanceof QueryRefusal && error.constructor === QueryRefusal) {
            throw new RefusedWithText(IN_ONE_MINUTE)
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
