import { describe, expect, test } from 'vitest'
import { isLower, isOpenLink, linkAboveShare } from './link-warning'

const NOW = 1_000_000
const link = (role: 'editor' | 'commentor' | 'viewer', expires_at: number | null = null) => ({
    role,
    is_active: true,
    expires_at,
})

describe('the warning about a link that gives more than a share', () => {
    test('a closed or an ended link is not open', () => {
        expect(isOpenLink(link('editor'), NOW)).toBe(true)
        expect(isOpenLink(link('editor', NOW + 1), NOW)).toBe(true)
        expect(isOpenLink(link('editor', NOW), NOW)).toBe(false)
        expect(isOpenLink({ ...link('editor'), is_active: false }, NOW)).toBe(false)
    })

    test('a lower role warns about the strongest link above it', () => {
        const links = [link('commentor'), link('editor'), link('viewer')]
        const found = linkAboveShare({ from: 'editor', to: 'viewer', links, now: NOW })
        expect(found?.role).toBe('editor')
    })

    test('a removal warns about any open link', () => {
        const found = linkAboveShare({
            from: 'viewer',
            to: null,
            links: [link('viewer')],
            now: NOW,
        })
        expect(found?.role).toBe('viewer')
    })

    test('a removal and a lower role lower a share, a higher or an equal role does not', () => {
        expect(isLower('viewer', null)).toBe(true)
        expect(isLower('editor', 'commentor')).toBe(true)
        expect(isLower('viewer', 'editor')).toBe(false)
        expect(isLower('viewer', 'viewer')).toBe(false)
    })

    test('a higher or an equal role, and a link that gives no more, do not warn', () => {
        const links = [link('viewer')]
        expect(linkAboveShare({ from: 'viewer', to: 'editor', links, now: NOW })).toBeUndefined()
        expect(linkAboveShare({ from: 'editor', to: 'viewer', links, now: NOW })).toBeUndefined()
        const ended = [link('editor', NOW - 1)]
        expect(linkAboveShare({ from: 'editor', to: null, links: ended, now: NOW })).toBeUndefined()
    })
})
