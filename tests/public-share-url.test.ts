import { setResolvedAddress } from '@tinycld/core/lib/server-address'
import { Platform } from 'react-native'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { publicShareUrl } from '~/tinycld/drive/lib/public-share-url'

// The Share dialog shows this link as soon as a public link exists. On a native
// build `window` is the global object with no `location`, so the link must come
// from the configured server address there, not from `window.location`.
describe('publicShareUrl', () => {
    const realOS = Platform.OS
    const hadWindow = 'window' in globalThis

    beforeAll(() => setResolvedAddress('https://team.tinycld.org'))

    afterEach(() => {
        Object.assign(Platform, { OS: realOS })
        if (!hadWindow) Reflect.deleteProperty(globalThis, 'window')
    })

    it('builds on the server address on native', () => {
        Object.assign(Platform, { OS: 'ios' })
        Object.assign(globalThis, { window: globalThis })
        expect(publicShareUrl('tok123')).toBe('https://team.tinycld.org/p/drive/share/tok123')
    })

    it('builds on the page origin on the web', () => {
        Object.assign(Platform, { OS: 'web' })
        Object.assign(globalThis, { window: { location: { origin: 'https://files.example.org' } } })
        expect(publicShareUrl('tok123')).toBe('https://files.example.org/p/drive/share/tok123')
    })
})
