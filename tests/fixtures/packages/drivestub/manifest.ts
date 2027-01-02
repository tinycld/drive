import { defineManifest } from '@ferrobase/client/manifest'

// A package that uses the items of drive, as text and calc do
export default defineManifest({
    name: 'drivestub',
    version: '1.0.0',
    description: 'Comments on the items of drive, for tests',
    peerVersions: { ferrobase: '>=0.0.1 <1', core: '>=1.0.0 <2', drive: '>=1.0.0 <2' },
    server: 'server/index.ts',
    client: {
        slots: {
            'core.previews': 'client/previews',
            'drive.itemActions': 'client/item-actions',
            'drive.documentKinds': 'client/document-kinds',
        },
    },
})
