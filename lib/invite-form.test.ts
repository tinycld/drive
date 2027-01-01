import { describe, expect, test } from 'vitest'
import { inviteSchema, invitesOf } from './invite-form'

const empty = { query: '', role: 'editor' as const, pending: [], message: '' }
const person = (email: string, role: 'editor' | 'viewer') => ({ email, name: email, role })

describe('the form of an invitation', () => {
    test('a typed text that is no address is an error', () => {
        const result = inviteSchema.safeParse({ ...empty, query: 'carla' })
        expect(result.error?.issues[0]).toMatchObject({
            path: ['query'],
            message: 'Enter an email address, or choose a person from the list',
        })
    })

    test('more than 50 addresses are an error', () => {
        const pending = Array.from({ length: 51 }, (_, i) => person(`a${i}@x.org`, 'viewer'))
        const result = inviteSchema.safeParse({ ...empty, pending })
        expect(result.error?.issues[0].message).toBe('You can invite 50 addresses at one time')
    })

    test('one call for each role, with the address that is still typed', () => {
        const pending = [person('a@x.org', 'viewer'), person('b@x.org', 'editor')]
        const values = inviteSchema.parse({ ...empty, pending, query: ' c@x.org ' })
        expect(invitesOf(values)).toEqual([
            { role: 'viewer', emails: ['a@x.org'] },
            { role: 'editor', emails: ['b@x.org', 'c@x.org'] },
        ])
    })
})
