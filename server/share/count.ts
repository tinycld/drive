// The one place that counts a download of a link: the button "Download" and the zip. A view counts nothing
import type { Db, Tx } from 'ferrobase:server'
import { countShareDownload } from '@tinycld/core/server/sharing/count-download'

/** `gone`: the link went away after its check. `used_up`: it has no download left. */
export type Counted = 'counted' | 'used_up' | 'gone'

export async function countLinkDownload(db: Pick<Db, 'transaction'>, id: string): Promise<Counted> {
    let isGone = false
    const isCounted = await countShareDownload(db, {
        read: async (tx: Tx) => {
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
