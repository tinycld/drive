import type { PackageNotifyEvents } from '@tinycld/core/client/lib/notify/registry'

declare module '@tinycld/core/client/lib/notify/events' {
    interface NotificationEvents {
        'drive.template_saved': { name: string }
    }
}

const events = {
    'drive.template_saved': { channels: ['toast'], variant: 'success' },
} satisfies PackageNotifyEvents

export default events
