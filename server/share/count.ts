// The one place that counts a download of a link: the button "Download" and the zip. A view counts nothing
import type { Db, Tx } from 'ferrobase:server'
import {
    countDownload,
    type DownloadCounters,
    type DownloadLimits,
} from '@tinycld/core/server/sharing/downloads'

type CountDb = Pick<Db, 'transaction'>

interface LinkCounters {
    /** Null when the row is gone. */
    read(tx: Tx): Promise<DownloadCounters | null>
    write(tx: Tx, next: DownloadCounters): Promise<unknown>
}

// The limits of the operator are for server code of core only, so a link of drive has none yet. 0 is no limit
const DOWNLOAD_LIMITS: DownloadLimits = { lifetime: 0, perDay: 0 }

// The form of `countShareDownload` of core, which comes with those limits
const countShareDownload = (db: CountDb, link: LinkCounters) =>
    db.transaction(async tx => {
        const counters = await link.read(tx)
        if (counters === null) return false
        const next = countDownload(counters, DOWNLOAD_LIMITS, Date.now())
        if (next === null) return false
        await link.write(tx, next)
        return true
    })

/** `gone`: the link went away after its check. `used_up`: it has no download left. */
export type Counted = 'counted' | 'used_up' | 'gone'

export async function countLinkDownload(db: CountDb, id: string): Promise<Counted> {
    let isGone = false
    const isCounted = await countShareDownload(db, {
        read: async tx => {
            const row = await tx.get('drive/share_links', id, {
                fields: ['downloads', 'day_downloads', 'download_day'] as const,
            })
            isGone = row === null
            return (
                row && {
                    count: row.downloads,
                    dayCount: row.day_downloads,
                    day: row.download_day ?? '',
                }
            )
        },
        write: (tx, next) =>
            tx.update('drive/share_links', id, {
                downloads: next.count,
                day_downloads: next.dayCount,
                download_day: next.day,
            }),
    })
    if (isCounted) return 'counted'
    return isGone ? 'gone' : 'used_up'
}
