// The moves that go in parts now. The bar of `TreeJobBar` shows each one

import { create } from '@tinycld/core/client/lib/store'
import { resetOnUserChange } from '@tinycld/core/client/lib/store-reset'

export interface TreeJob {
    id: number
    /** "Moving" */
    verb: string
    done: number
    total: number
    isStopping: boolean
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
        set(s => ({
            jobs: s.jobs.map(job => (job.id === id ? { ...job, isStopping: true } : job)),
        })),
    end: id => set(s => ({ jobs: s.jobs.filter(job => job.id !== id) })),
}))

resetOnUserChange(useTreeJobStore)

let nextId = 0

interface Watch {
    onProgress: (done: number, total: number) => void
    shouldStop: () => boolean
}

/** Runs `run` with its progress in the bar. It has no bar while it has one call only. */
export async function tracked<T>(
    verb: string,
    isClosed: () => boolean,
    run: (watch: Watch) => Promise<T>
) {
    const id = ++nextId
    const { put, end } = useTreeJobStore.getState()
    try {
        return await run({
            onProgress: (done, total) => put({ id, verb, done, total }),
            shouldStop: () =>
                isClosed() ||
                useTreeJobStore.getState().jobs.some(job => job.id === id && job.isStopping),
        })
    } finally {
        end(id)
    }
}
