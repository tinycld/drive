import { formatDate, formatTimeAgo } from '@tinycld/core/shared/lib/format-utils'

const DAY = 86_400_000

export const EXPIRY_OPTIONS = [
    { days: 7, label: 'In 7 days' },
    { days: 30, label: 'In 30 days' },
    { days: 90, label: 'In 90 days' },
    { days: 0, label: 'Never' },
]

/** The end of a link that has `days` from now, or null for one with no end. */
export const endOfLink = (days: number, now: number): number | null =>
    days === 0 ? null : now + days * DAY

export function endText(end: number | null | undefined, now: number) {
    if (!end) return 'Never expires'
    return `${end > now ? 'Expires' : 'Ended'} ${formatDate(end)}`
}

export function usageText(downloads: number, lastUsed: number | null | undefined) {
    const count = downloads === 1 ? '1 download' : `${downloads} downloads`
    const opened = lastUsed ? `Last opened ${formatTimeAgo(lastUsed)}` : 'Not opened yet'
    return `${count} · ${opened}`
}
