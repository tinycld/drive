import type { PackageNotifyEvents } from '@tinycld/core/client/lib/notify/registry'

declare module '@tinycld/core/client/lib/notify/events' {
    interface NotificationEvents {
        'drive.template_saved': { name: string }
        'drive.save_succeeded': { name: string }
        'drive.save_failed': { reason: string }
    }
}

const events = {
    'drive.template_saved': { channels: ['toast'], variant: 'success' },
    'drive.save_succeeded': { channels: ['toast'], variant: 'success' },
    'drive.save_failed': { channels: ['toast'], variant: 'error' },
} satisfies PackageNotifyEvents

export default events
