import { describe, expect, test } from 'vitest'
import { visitorAnswer } from './visitor-answer'

const answer = (status: number, body: object = {}) => Response.json(body, { status })

describe('who the visitor of a link is', () => {
    test('a person with an own right gets the place of the item in the app', async () => {
        const body = { kind: 'member', role: 'viewer', item: 'i1', isFolder: true }
        expect(await visitorAnswer(answer(200, body), () => '/here')).toEqual({
            kind: 'member',
            role: 'viewer',
            href: '/here',
        })
    })

    // The page says that the link is closed. It is no failure to report: core writes a warning for a throw, and only then
    test('a closed link, a missing one and too many requests give no own right, with no throw', async () => {
        for (const status of [404, 410, 429]) {
            expect(await visitorAnswer(answer(status), () => '')).toEqual({
                kind: 'visitor',
                role: null,
                href: null,
            })
        }
    })

    test('another refusal is a failure', async () => {
        await expect(visitorAnswer(answer(500), () => '')).rejects.toThrow('500')
    })
})
