import { describe, expect, it } from 'vitest'
import { downloadEach } from './download-each'

describe('a download of several items', () => {
    it('takes the items one after the other', async () => {
        const taken: string[] = []
        await downloadEach({ isClosed: false }, ['a', 'b'], async item => {
            taken.push(item)
        })
        expect(taken).toEqual(['a', 'b'])
    })

    // The share sheet of a device can stay open across a sign-out
    it('ends at a change of the user', async () => {
        const session = { isClosed: false }
        const taken: string[] = []
        await downloadEach(session, ['a', 'b'], async item => {
            taken.push(item)
            session.isClosed = true
        })
        expect(taken).toEqual(['a'])
    })
})
