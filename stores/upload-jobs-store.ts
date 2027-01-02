import { create } from '@tinycld/core/client/lib/store'
import { resetOnUserChange } from '@tinycld/core/client/lib/store-reset'
import type { UploadJob } from '../lib/upload-run'

interface UploadJobsState {
    /** What a running or a failed upload needs, by the id of its row in the upload store of core. */
    jobs: ReadonlyMap<string, UploadJob>
    /** The drops whose empty folders are not made yet. An abort stops them. */
    drops: ReadonlySet<AbortController>
}

// No part of the screen reads it in a render. Each change makes a new map or set: a reset then gives the empty ones back
export const useUploadJobsStore = create<UploadJobsState>()(() => ({
    jobs: new Map(),
    drops: new Set(),
}))

resetOnUserChange(useUploadJobsStore)

// A job that leaves the store stops: a cancel, or a change of the user. A change of the user also stops each drop
useUploadJobsStore.subscribe((state, before) => {
    for (const [id, job] of before.jobs) {
        if (!state.jobs.has(id)) job.controller.abort()
    }
    if (state.drops !== useUploadJobsStore.getInitialState().drops) return
    for (const drop of before.drops) drop.abort()
})

const changeJobs = (edit: (jobs: Map<string, UploadJob>) => void) =>
    useUploadJobsStore.setState(state => {
        const jobs = new Map(state.jobs)
        edit(jobs)
        return { jobs }
    })

const changeDrops = (edit: (drops: Set<AbortController>) => void) =>
    useUploadJobsStore.setState(state => {
        const drops = new Set(state.drops)
        edit(drops)
        return { drops }
    })

const get = (id: string) => useUploadJobsStore.getState().jobs.get(id)
const remove = (id: string) => changeJobs(jobs => jobs.delete(id))

export const uploadJobs = {
    get,
    put: (added: UploadJob[]) =>
        changeJobs(jobs => {
            for (const job of added) jobs.set(job.id, job)
        }),
    /** The end of an upload. */
    remove,
    /** The stop of an upload by the user. The last one of a drop also stops the empty folders of that drop. */
    cancel(id: string) {
        const drop = get(id)?.drop
        remove(id)
        const jobs = [...useUploadJobsStore.getState().jobs.values()]
        if (drop && !jobs.some(job => job.drop === drop)) drop.abort()
    },
    putDrop: (drop: AbortController) => changeDrops(drops => drops.add(drop)),
    removeDrop: (drop: AbortController) => changeDrops(drops => drops.delete(drop)),
}
