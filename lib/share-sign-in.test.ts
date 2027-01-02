import { describe, expect, test } from 'vitest'
import { codeSchema, emailSchema, offeredRole, signedInText } from './share-sign-in'

const guest = { role: 'guest' }

describe('who can sign in at a link with a code', () => {
    test('nobody signed in, at a commentor or editor link', () => {
        expect(offeredRole('commentor', null, null)).toBe('commentor')
        expect(offeredRole('editor', null, null)).toBe('editor')
        expect(offeredRole('viewer', null, null)).toBeNull()
    })

    test('a guest whose own role is weaker than the link', () => {
        expect(offeredRole('commentor', guest, null)).toBe('commentor')
        expect(offeredRole('editor', guest, 'commentor')).toBe('editor')
        expect(offeredRole('commentor', guest, 'commentor')).toBeNull()
        expect(offeredRole('commentor', guest, 'editor')).toBeNull()
    })

    // A code never signs in an account of the organization
    test('not a person of the organization', () => {
        expect(offeredRole('editor', { role: 'member' }, null)).toBeNull()
    })
})

describe('the forms of the sign-in', () => {
    test('an address', () => {
        expect(emailSchema.safeParse({ email: ' a@example.org ' }).data?.email).toBe(
            'a@example.org'
        )
        expect(emailSchema.safeParse({ email: 'a' }).success).toBe(false)
    })

    test('a code of 6 digits, and a name that can be empty', () => {
        expect(codeSchema.safeParse({ code: ' 012345 ', name: '' }).data?.code).toBe('012345')
        expect(codeSchema.safeParse({ code: '12345', name: '' }).success).toBe(false)
        expect(codeSchema.safeParse({ code: '123456', name: 'x'.repeat(201) }).success).toBe(false)
    })

    test('the line after the sign-in', () => {
        expect(signedInText('a@example.org', 'commentor')).toBe(
            'You are signed in as a@example.org. You can comment on this file.'
        )
        expect(signedInText('a@example.org', 'editor')).toBe(
            'You are signed in as a@example.org. You can edit this file.'
        )
    })
})
