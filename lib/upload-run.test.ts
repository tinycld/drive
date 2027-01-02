import { FerrobaseError } from '@ferrobase/client'
import { expect, test, vi } from 'vitest'
import { folderJob, runUpload, type Target, uploadJob } from './upload-run'

// A write of the fake collection: the client waits with `when`
const write = (done: Promise<void> = Promise.resolve()) => ({ when: () => done })
const refused = (error: Error) => ({ when: () => Promise.reject(error) })

/** A collection that keeps each inserted name. `answer` gives the write of each insert. */
function target(answer: () => unknown = write) {
    const names: string[] = []
    let stored = 0
    const uploadFile = vi.fn(async () => ({ id: `file-${++stored}` }))
    const items = {
        has: () => false,
        insert: (values: { name: string }) => {
            names.push(values.name)
            return answer()
        },
    }
    return { names, uploadFile, target: { items, uploadFile, userId: 'me' } as unknown as Target }
}

const picked = { file: new File([], 'a.txt'), name: 'a.txt', type: 'text/plain', size: 0 }

test('a name of a device that is a path becomes one that is none', () => {
    expect(folderJob('..', null, null).name).toBe('_')
    expect(uploadJob({ ...picked, name: 'a/b.txt' }, null, null).name).toBe('a_b.txt')
})

test('a cancel stops the folders that are not made yet', async () => {
    const first = Promise.withResolvers<void>()
    const { names, target: to } = target(() => write(first.promise))
    const top = folderJob('top', null, null)
    const job = uploadJob(picked, folderJob('below', top, null), null)
    const done = runUpload(job, to)
    await vi.waitFor(() => expect(names).toEqual(['top']))
    job.controller.abort()
    first.resolve()
    expect(await done).toBe(false)
    expect(names).toEqual(['top'])
})

const goneFile = () =>
    new FerrobaseError(
        'invalid_row',
        'field "file": no file with this id can be attached here',
        undefined,
        { field: 'file' }
    )

test('a second try whose stored file is gone uploads the file again', async () => {
    const refusals = [new FerrobaseError('offline', 'no connection'), goneFile()]
    const { uploadFile, target: to } = target(() => {
        const error = refusals.shift()
        return error ? refused(error) : write()
    })
    const job = uploadJob(picked, null, null)
    expect(await runUpload(job, to)).toBe(false)
    expect(await runUpload(job, to)).toBe(true)
    expect(uploadFile).toHaveBeenCalledTimes(2)
})

test('a new upload whose file is refused is not sent two times', async () => {
    const { uploadFile, target: to } = target(() => refused(goneFile()))
    expect(await runUpload(uploadJob(picked, null, null), to)).toBe(false)
    expect(uploadFile).toHaveBeenCalledTimes(1)
})
