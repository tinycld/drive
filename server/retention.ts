import { cron, jobs, log } from 'ferrobase:server'
import { thinAll, thinDb } from './thin'

const JOB = 'drive.retention'
// Half of the 10 s that one run has
const RUN_BUDGET_MS = 5_000

jobs.define<{ after: string } | null>(JOB, async ({ payload, db }) => {
    const end = Date.now() + RUN_BUDGET_MS
    const next = await thinAll(
        thinDb(db),
        payload?.after ?? '',
        Date.now(),
        () => Date.now() >= end,
        // The next day tries this item again
        (item, error) =>
            log.error('drive.retention', 'versions of a file were not thinned', {
                item,
                error: String(error),
            })
    )
    if (next !== null) await jobs.enqueue(JOB, { after: next }, { key: `${JOB}.next` })
})

cron.schedule(JOB, '23 3 * * *', JOB)
