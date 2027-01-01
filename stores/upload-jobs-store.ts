import { create } from '@tinycld/core/client/lib/store'
import { resetOnUserChange } from '@tinycld/core/client/lib/store-reset'
import type { UploadJob } from '../lib/upload-run'

interface UploadJobsState {
    /** What a running or a failed upload needs, by the id of its row in the upload store of core. */
    jobs: ReadonlyMap<string, UploadJob>
}

// No part of the screen reads it in a render. Each change makes a new map: a reset then gives the empty one back
export const useUploadJobsStore = create<UploadJobsState>()(() => ({ jobs: new Map() }))

resetOnUserChange(useUploadJobsStore)

// A job that leaves the store stops: a cancel, or a change of the user
useUploadJobsStore.subscribe(({ jobs }, { jobs: before }) => {
    for (const [id, job] of before) {
        if (!jobs.has(id)) job.controller.abort()
    }
})

const change = (edit: (jobs: Map<string, UploadJob>) => void) =>
    useUploadJobsStore.setState(state => {
        const jobs = new Map(state.jobs)
        edit(jobs)
        return { jobs }
    })

export const uploadJobs = {
    get: (id: string) => useUploadJobsStore.getState().jobs.get(id),
    put: (added: UploadJob[]) =>
        change(jobs => {
            for (const job of added) jobs.set(job.id, job)
        }),
    remove: (id: string) => change(jobs => jobs.delete(id)),
}
