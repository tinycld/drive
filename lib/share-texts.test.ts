import { FerrobaseError } from '@ferrobase/client'
import { PublicShareError } from '@tinycld/core/client/components/public-share/types'
import { errorToString } from '@tinycld/core/client/lib/errors'
import { QueryRefusal } from '@tinycld/core/client/lib/query-errors'
import { UserError } from '@tinycld/core/client/lib/user-error'
import { describe, expect, test } from 'vitest'
import { ZIP_BYTES_AT_MOST } from '../shared/limits'
import {
    forUser,
    RefusedWithText,
    refusalText,
    refusalTexts,
    timedRefusal,
    zipBoundText,
} from './share-texts'

const refusal = (status: number) => new PublicShareError(status, `refused: ${status}`)

describe('the texts of a refused link', () => {
    test('a link that is not open now, and one that is not there', () => {
        expect(refusalTexts(refusal(410))).toEqual({
            title: 'Link not available',
            text: 'This link is not open now. Ask the person who sent it.',
        })
        expect(refusalTexts(refusal(404))).toEqual({
            title: 'Link not found',
            text: 'This link does not exist, or the file was removed.',
        })
    })

    test('a server that does not answer is not a link that is gone', () => {
        const error = Object.assign(new Error('fetch failed'), { name: 'ServerUnreachableError' })
        expect(refusalTexts(error)).toEqual({
            title: 'Could not open this link',
            text: 'The server could not be reached.',
        })
    })

    test('too many requests say when to try again', async () => {
        const limit = new FerrobaseError('too_many_requests', 'Too many requests. Try again later.')
        const error = await timedRefusal(Promise.reject(limit)).catch((caught: unknown) => caught)
        // A refusal, so the log of queries has no error for it
        expect(error).toBeInstanceOf(QueryRefusal)
        expect(refusalTexts(error)).toEqual({
            title: 'Could not open this link',
            text: 'Too many requests. Wait one minute and try again.',
        })
    })

    // Core gives the refusal of the opening of a link as this error
    test('too many openings of a link say when to try again', async () => {
        const limit = new QueryRefusal('the server refused a share request: 429')
        const error = await timedRefusal(Promise.reject(limit)).catch((caught: unknown) => caught)
        expect(refusalTexts(error).text).toBe('Too many requests. Wait one minute and try again.')
    })

    test('a refusal that names its time keeps its text', async () => {
        const text = 'Too many codes or tries. Wait 15 minutes and try again.'
        const limit = new FerrobaseError('too_many_requests', text)
        const error = await timedRefusal(Promise.reject(limit)).catch((caught: unknown) => caught)
        expect(error).toBeInstanceOf(QueryRefusal)
        expect(refusalText(error, 'fallback')).toBe(text)
    })

    // The codes of the refusals of the routes of a link. Each one is an answer, so the log of queries has no error
    test('each refusal of a route of a link is quiet, and keeps its text', async () => {
        for (const code of [
            'invalid_token',
            'too_many_downloads',
            'download_limit',
            'zip_too_large',
        ]) {
            const refused = new FerrobaseError(code, `why: ${code}`)
            const error = await timedRefusal(Promise.reject(refused)).catch(
                (caught: unknown) => caught
            )
            expect(error).toBeInstanceOf(QueryRefusal)
            expect(refusalText(error, 'fallback')).toBe(`why: ${code}`)
        }
    })

    test('a server that failed is a defect', async () => {
        const failed = new FerrobaseError('server_error', 'The server could not answer.')
        await expect(timedRefusal(Promise.reject(failed))).rejects.toBe(failed)
    })

    // A form and a download show only the text of a `UserError`
    test('a refusal with a text, as an error for the user', async () => {
        const gone = Promise.reject(new RefusedWithText('This file is not there.'))
        const error = await forUser(gone).catch((caught: unknown) => caught)
        expect(error).toBeInstanceOf(UserError)
        expect(errorToString(error)).toBe('This file is not there.')
    })

    test('another error has the text of the app', () => {
        expect(refusalText(new Error('x'), 'fallback')).toBe('fallback')
    })

    test('another error passes as it is', async () => {
        const gone = refusal(410)
        await expect(timedRefusal(Promise.reject(gone))).rejects.toBe(gone)
    })
})

describe('the limits of a zip that the page knows', () => {
    const file = (size: number) => ({ size })
    const many = (count: number) => Array.from({ length: count }, () => file(0))

    test('a folder within the limits has no text', () => {
        expect(zipBoundText([file(ZIP_BYTES_AT_MOST)], false)).toBeNull()
        expect(zipBoundText(many(2000), false)).toBeNull()
    })

    test('too many bytes in the files of the list', () => {
        expect(zipBoundText([file(ZIP_BYTES_AT_MOST), file(1)], false)).toBe(
            'This folder is too large to download at once. Its files are more than 500 MB.'
        )
    })

    test('too many items, also when not all pages are there', () => {
        const text =
            'This folder is too large to download at once. It has more than 2,000 files and folders.'
        expect(zipBoundText(many(2001), false)).toBe(text)
        expect(zipBoundText(many(2000), true)).toBe(text)
    })
})
