import { FerrobaseError } from '@ferrobase/client'
import { PublicShareError } from '@tinycld/core/client/components/public-share/types'
import { QueryRefusal } from '@tinycld/core/client/lib/query-errors'
import { describe, expect, test } from 'vitest'
import { ZIP_BYTES_AT_MOST } from '../shared/limits'
import { refusalTexts, timedRefusal, zipBoundText } from './share-texts'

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
        expect(error).toMatchObject({ code: 'too_many_requests' })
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
        await expect(timedRefusal(Promise.reject(limit))).rejects.toThrow(text)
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
