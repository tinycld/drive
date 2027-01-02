// The editor of the stub for a visitor of a share link, through the slot of core

import type { PreviewContribution } from '@tinycld/core/client/file-viewer/types'

const contribution: PreviewContribution = {
    shareEditors: {
        'application/x-drivestub': { load: () => import('./StubShareEditor') },
    },
}
export default contribution
