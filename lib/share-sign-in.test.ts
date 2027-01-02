import { describe, expect, test } from 'vitest'
import {
    codeSchema,
    emailSchema,
    lineRole,
    offeredRole,
    offerText,
    signedInText,
} from './share-sign-in'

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
        expect(signedInText('a@example.org', 'commentor', true)).toBe(
            'You are signed in as a@example.org. You can comment on this file.'
        )
        expect(signedInText('a@example.org', 'editor', true)).toBe(
            'You are signed in as a@example.org. You can edit this file.'
        )
        expect(signedInText('a@example.org', 'viewer', true)).toBe(
            'You are signed in as a@example.org. You can view this file.'
        )
    })

    // With no editor of a package, the page of the link cannot comment or edit
    test('the texts for a type with no editor', () => {
        expect(offerText('editor', false)).toBe(
            'You can open this file in Drive after you sign in.'
        )
        expect(offerText('editor', true)).toBe('You can edit this file after you sign in.')
        expect(signedInText('a@example.org', 'editor', false)).toBe(
            'You are signed in as a@example.org. You can open this file in Drive.'
        )
    })
})

describe('the role in the line of a signed-in guest', () => {
    test('the stronger of the own share and the link, after the sign-in', () => {
        expect(lineRole('commentor', guest, 'editor', true, null)).toBe('editor')
        expect(lineRole('editor', guest, 'commentor', true, null)).toBe('editor')
        // The answer about the guest is not there yet
        expect(lineRole('commentor', guest, null, true, null)).toBe('commentor')
    })

    test('the own role after a reload, and no line while a sign-in can give more', () => {
        expect(lineRole('commentor', guest, 'editor', false, null)).toBe('editor')
        expect(lineRole('viewer', guest, 'viewer', false, null)).toBe('viewer')
        expect(lineRole('editor', guest, 'commentor', false, 'editor')).toBeNull()
        expect(lineRole('editor', guest, null, false, null)).toBeNull()
    })

    test('no line for another account, or for nobody', () => {
        expect(lineRole('editor', { role: 'member' }, 'editor', false, null)).toBeNull()
        expect(lineRole('editor', null, null, true, 'editor')).toBeNull()
    })
})
