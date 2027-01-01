import { create } from '@tinycld/core/client/lib/store'
import { resetOnUserChange } from '@tinycld/core/client/lib/store-reset'
import type { UploadJob } from '../lib/upload-run'

interface UploadJobsState {
    /** What a running or a failed upload needs, by the id of its row in the upload store of core. */
    jobs: Map<string, UploadJob>
}

// No part of the screen reads it in a render, so a change of the map tells nobody
export const useUploadJobsStore = create<UploadJobsState>()(() => ({ jobs: new Map() }))

resetOnUserChange(useUploadJobsStore)

export const uploadJobs = () => useUploadJobsStore.getState().jobs
