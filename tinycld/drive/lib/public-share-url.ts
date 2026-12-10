import { PB_SERVER_ADDR } from '@tinycld/core/lib/pocketbase'
import { Platform } from 'react-native'

// The address a visitor opens to see a public share link. The web uses the page's
// own origin. Native uses the configured server address: there `window` is the
// global object and has no `location`, so `window.location.origin` throws.
export function publicShareUrl(token: string): string {
    const path = `/p/drive/share/${token}`
    if (Platform.OS === 'web') return `${window.location.origin}${path}`
    return `${PB_SERVER_ADDR}${path}`
}
