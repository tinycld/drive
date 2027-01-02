import { describe, expect, it, vi } from 'vitest'
import { sharePageHref } from './share-routing'

// Node cannot load the native files
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }))
vi.mock('ferrobase:packages', () => ({
    packages: [{ name: 'drive', mount: '/a/drive', publicMount: '/p/drive' }],
    slot: () => [],
}))

// A device keeps one page for each path. A query adds no page, so "back" would leave the link
describe('sharePageHref on a device', () => {
    it('gives each folder a path of its own, so that "back" goes up one folder', () => {
        expect(sharePageHref('tk', { folder: 'f1' })).toBe('/p/drive/share/tk/folder/f1')
        expect(sharePageHref('tk', { folder: 'f1', file: 'x' })).toBe(
            '/p/drive/share/tk/folder/f1?file=x'
        )
    })

    it('keeps the address of the link for its own folder', () => {
        expect(sharePageHref('tk')).toBe('/p/drive/share/tk')
        expect(sharePageHref('tk', { folder: '', file: 'x' })).toBe('/p/drive/share/tk?file=x')
    })
})
