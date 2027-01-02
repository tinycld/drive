import { expect, test } from 'vitest'
import { uploadJobs, useUploadJobsStore } from '../stores/upload-jobs-store'
import { uploadJob } from './upload-run'

const job = () =>
    uploadJob({ file: new File([], 'a.txt'), name: 'a.txt', type: '', size: 0 }, null, null)

test('a change of the user keeps no job of the earlier user and stops its upload', () => {
    const running = job()
    uploadJobs.put([running])
    // What `resetOnUserChange` does
    useUploadJobsStore.setState(useUploadJobsStore.getInitialState(), true)
    expect(uploadJobs.get(running.id)).toBeUndefined()
    expect(running.controller.signal.aborted).toBe(true)
    expect(useUploadJobsStore.getInitialState().jobs.size).toBe(0)
})

test('a job that is removed stops, and the others go on', () => {
    const [gone, kept] = [job(), job()]
    uploadJobs.put([gone, kept])
    uploadJobs.remove(gone.id)
    expect(gone.controller.signal.aborted).toBe(true)
    expect(kept.controller.signal.aborted).toBe(false)
})
