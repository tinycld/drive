import { describe, expect, test } from 'vitest'
import {
    codeSchema,
    emailSchema,
    lineRole,
    offeredRole,
    offerText,
    signedInText,
    signedOutText,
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
    const signedIn = { id: 'g1', role: 'guest' }

    test('the stronger of the own share and the link, after the sign-in', () => {
        expect(lineRole('commentor', signedIn, 'editor', 'g1')).toBe('editor')
        expect(lineRole('editor', signedIn, 'commentor', 'g1')).toBe('editor')
        // The answer about the guest is not there yet
        expect(lineRole('commentor', signedIn, null, 'g1')).toBe('commentor')
    })

    // Also a guest whose share is weaker than the link: the line has the way to sign out
    test('the own role with no sign-in on this page', () => {
        expect(lineRole('commentor', signedIn, 'editor', null)).toBe('editor')
        expect(lineRole('viewer', signedIn, 'viewer', null)).toBe('viewer')
        expect(lineRole('editor', signedIn, 'commentor', null)).toBe('commentor')
        expect(lineRole('editor', signedIn, null, null)).toBeNull()
    })

    // The page signed in one guest, and another tab then another one
    test('not the role of the link for a guest that another tab signed in', () => {
        const other = { id: 'g2', role: 'guest' }
        expect(lineRole('editor', other, null, 'g1')).toBeNull()
        expect(lineRole('editor', other, 'viewer', 'g1')).toBe('viewer')
    })

    test('no line for another account, or for nobody', () => {
        expect(lineRole('editor', { id: 'm1', role: 'member' }, 'editor', null)).toBeNull()
        expect(lineRole('editor', null, null, 'g1')).toBeNull()
    })
})

// The device is signed out in each case: only the server can have kept the session
test('the text after a sign-out', () => {
    expect(signedOutText(true)).toBe('You are signed out.')
    expect(signedOutText(false)).toBe(
        'You are signed out on this device. The server did not confirm it.'
    )
})
