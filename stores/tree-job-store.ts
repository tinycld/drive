// The moves that go in parts now. The bar of `TreeJobBar` shows each one

import { create } from '@tinycld/core/client/lib/store'
import { resetOnUserChange } from '@tinycld/core/client/lib/store-reset'
import { useToastStore } from '@tinycld/core/client/lib/stores/toast-store'
import { afterEarlier, takeBack } from '../lib/item-queue'
import { notStartedText } from '../lib/tree-texts'
import { READ_MS } from '../lib/undo-toast'

export interface TreeJob {
    id: number
    /** The items of the run: "Stop" also takes back the runs that wait for them */
    items: readonly string[]
    /** "Moving" */
    verb: string
    done: number
    total: number
    isStopping: boolean
    /** The run waits for an earlier run of its items */
    isWaiting?: boolean
}

interface TreeJobState {
    jobs: TreeJob[]
    put: (job: Omit<TreeJob, 'isStopping'>) => void
    stop: (id: number) => void
    end: (id: number) => void
}

export const useTreeJobStore = create<TreeJobState>()(set => ({
    jobs: [],
    put: job =>
        set(s => {
            const old = s.jobs.find(other => other.id === job.id)
            const next = { ...job, isStopping: old?.isStopping ?? false }
            const jobs = old
                ? s.jobs.map(other => (other.id === job.id ? next : other))
                : [...s.jobs, next]
            return { jobs }
        }),
    stop: id =>
        set(s => {
            const taken = takeBack(s.jobs.find(job => job.id === id)?.items ?? [])
            tellNotStarted(taken.size)
            // A waiting run with no item left has nothing more to show
            const isDone = (job: TreeJob) => job.isWaiting && job.items.every(i => taken.has(i))
            return {
                jobs: s.jobs
                    .filter(job => !isDone(job))
                    .map(job => (job.id === id ? { ...job, isStopping: true } : job)),
            }
        }),
    end: id => set(s => ({ jobs: s.jobs.filter(job => job.id !== id) })),
}))

resetOnUserChange(useTreeJobStore)

let nextId = 0

function tellNotStarted(count: number) {
    if (count === 0) return
    useToastStore.getState().addToast({
        title: 'Stopped',
        body: notStartedText(count),
        variant: 'info',
        duration: READ_MS,
    })
}

/** As `afterEarlier`, with a row in the bar while the run waits: an earlier write with no answer can hold it long. */
export function inTurn<T>(
    ids: readonly string[],
    run: (taken: ReadonlySet<string>) => Promise<T>,
    isInClient?: () => boolean
) {
    return afterEarlier(ids, run, isInClient, () => {
        const id = ++nextId
        const { put, end } = useTreeJobStore.getState()
        const total = ids.length
        put({ id, items: ids, verb: '', done: 0, total, isWaiting: true })
        return () => end(id)
    })
}

interface Watch {
    onProgress: (done: number, total: number) => void
    shouldStop: () => boolean
}

/** Runs `run` with its progress in the bar. It has no bar while it has one call only. */
export async function tracked<T>(
    verb: string,
    items: readonly string[],
    isClosed: () => boolean,
    run: (watch: Watch) => Promise<T>
) {
    const id = ++nextId
    const { put, end } = useTreeJobStore.getState()
    try {
        return await run({
            onProgress: (done, total) => put({ id, items, verb, done, total }),
            shouldStop: () =>
                isClosed() ||
                useTreeJobStore.getState().jobs.some(job => job.id === id && job.isStopping),
        })
    } finally {
        end(id)
    }
}
