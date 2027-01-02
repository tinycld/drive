import { defineManifest } from '@ferrobase/client/manifest'

export default defineManifest({
    name: 'drive',
    version: '1.0.0',
    description: 'Cloud file storage, with WebDAV',
    // `dav` is a Rust package of the server binary, which the server installs at start. The WebDAV entry of this
    // package needs it as a peer.
    peerVersions: { ferrobase: '>=0.0.1 <1', core: '>=1.0.0 <2', dav: '>=0.0.1 <1' },
    server: 'server/index.ts',
    // `server/access-rows.ts` changes the rows of one share with one statement
    capabilities: { sql: true },
    client: {
        nav: { label: 'Drive', icon: 'hard-drive', order: 12 },
        publicRoutes: 'public-routes',
        settings: [
            { id: 'versions', label: 'Versions', component: 'settings/versions' },
            { id: 'account-file-server', label: 'File server', component: 'settings/file-server' },
        ],
        slotTypes: {
            itemActions: 'client/item-actions#DriveItemActions',
            documentKinds: 'client/document-kinds#DriveDocumentKinds',
        },
        slots: {
            'core.guestShares': 'client/guest-shares',
            'core.packageKey': 'client/package-key',
            'core.notifyEvents': 'client/notify-events',
            'core.notificationTypes': 'client/notification-types',
            'core.previews': 'client/previews',
            'core.recordPickers': 'client/record-pickers',
        },
    },
})
