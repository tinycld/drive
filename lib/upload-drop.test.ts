import { expect, test, vi } from 'vitest'
import { uploadJobs, useUploadJobsStore } from '../stores/upload-jobs-store'
import { folderJob, makeEmptyFolders, type Target, uploadJob } from './upload-run'

/** A collection whose writes wait for `release`. It keeps each inserted name. */
function held() {
    const gate = Promise.withResolvers<void>()
    const names: string[] = []
    const items = {
        has: () => false,
        insert: (values: { name: string }) => {
            names.push(values.name)
            return { when: () => gate.promise }
        },
    }
    const target = { items, userId: 'me' } as unknown as Target
    return { names, target, release: gate.resolve }
}

const emptyFolders = () => {
    const top = folderJob('top', null, null)
    return [folderJob('one', top, null), folderJob('two', top, null)]
}

const jobOf = (drop: AbortController) =>
    uploadJob({ file: new File([], 'a.txt'), name: 'a.txt', type: '', size: 0 }, null, null, drop)

async function cancelled(stop: (drop: AbortController) => void) {
    const { names, target, release } = held()
    const drop = new AbortController()
    uploadJobs.putDrop(drop)
    const failed = vi.fn()
    const done = makeEmptyFolders(emptyFolders(), null, target, drop.signal, failed)
    await vi.waitFor(() => expect(names).toEqual(['top']))
    stop(drop)
    release()
    await done
    return { names, failed }
}

test('a cancel of the last file of a drop stops its empty folders', async () => {
    const { names, failed } = await cancelled(drop => {
        const job = jobOf(drop)
        uploadJobs.put([job])
        uploadJobs.cancel(job.id)
    })
    expect(names).toEqual(['top'])
    expect(failed).not.toHaveBeenCalled()
})

test('a cancel of one of two files of a drop keeps its empty folders', async () => {
    const { names } = await cancelled(drop => {
        const jobs = [jobOf(drop), jobOf(drop)]
        uploadJobs.put(jobs)
        uploadJobs.cancel(jobs[0].id)
    })
    expect(names).toEqual(['top', 'one', 'two'])
})

test('a change of the user stops the empty folders', async () => {
    const { names } = await cancelled(() => {
        useUploadJobsStore.setState(useUploadJobsStore.getInitialState(), true)
    })
    expect(names).toEqual(['top'])
})
