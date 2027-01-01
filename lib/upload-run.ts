// The upload of one file or folder: the bytes first, then the item with the id of the stored file. The id of the item
// is made before the first try, so a second try after a lost answer makes no second item
import type { FerrobaseCollection } from '@ferrobase/client'
import { useUploadStore } from '@tinycld/core/client/file-viewer/upload-store'
import { errorToString } from '@tinycld/core/client/lib/errors'
import { log } from '@tinycld/core/client/lib/logger'
import {
    makeNewRecord,
    type RecordOfDraft,
    saveNewRecord,
} from '@tinycld/core/client/lib/new-record'
import { type Files, throttleProgress, type UploadFile } from '@tinycld/core/client/lib/upload-file'
import { mimeOf } from '@tinycld/drive/shared/mime'
import type schema from '../schema'

export interface Target {
    items: FerrobaseCollection<typeof schema.items>
    uploadFile: Files['uploadFile']
    userId: string
}

export interface FolderJob {
    name: string
    /** The folder of the drop that has it, or null at the top. */
    folder: FolderJob | null
    /** Where the drop was: null is My Files. */
    root: string | null
    record: RecordOfDraft
    id: string
    /** Set while it is made and after that. A failure clears it, so that a second try makes it. */
    made: Promise<string> | null
}

export interface UploadJob {
    id: string
    file: UploadFile
    name: string
    type: string
    size: number
    folder: FolderJob | null
    root: string | null
    record: RecordOfDraft
    /** The stored file, so that a second try sends no byte again. */
    fileId: string | null
    controller: AbortController
}

const newRecord = () => {
    const record = makeNewRecord()
    return { record, id: record.store.getState().id }
}

export function folderJob(name: string, folder: FolderJob | null, root: string | null): FolderJob {
    return { name: name.normalize('NFC'), folder, root, ...newRecord(), made: null }
}

interface NewFile {
    file: UploadFile
    name: string
    type: string
    size: number
}

export function uploadJob(file: NewFile, folder: FolderJob | null, root: string | null): UploadJob {
    return {
        ...file,
        name: file.name.normalize('NFC'),
        folder,
        root,
        ...newRecord(),
        fileId: null,
        controller: new AbortController(),
    }
}

const parentOf = (job: UploadJob | FolderJob, target: Target) =>
    job.folder ? makeFolder(job.folder, target) : Promise.resolve(job.root)

async function insertFolder(job: FolderJob, target: Target): Promise<string> {
    const { items, userId } = target
    const parent = await parentOf(job, target)
    const values = { name: job.name, parent, is_folder: true }
    await saveNewRecord(items, job.record, {
        values,
        insert: id => items.insert({ id, ...values, owner: userId, size: 0, mime_type: '' }),
        change: (id, changed) =>
            items.update(id, draft => {
                Object.assign(draft, changed)
            }),
    })
    return job.id
}

/** Makes the folder of a dropped tree, and the folders above it first. Each is made one time. */
export function makeFolder(job: FolderJob, target: Target): Promise<string> {
    job.made ??= insertFolder(job, target).catch(error => {
        job.made = null
        throw error
    })
    return job.made
}

async function send(job: UploadJob, target: Target, signal: AbortSignal) {
    const { items, uploadFile, userId } = target
    const parent = await parentOf(job, target)
    signal.throwIfAborted()
    const onProgress = throttleProgress(loaded =>
        useUploadStore.getState().update(job.id, { status: 'uploading', loaded })
    )
    job.fileId ??= (await uploadFile(job.file, { onProgress, signal })).id
    signal.throwIfAborted()
    const values = {
        name: job.name,
        parent,
        is_folder: false,
        file: job.fileId,
        size: job.size,
        mime_type: mimeOf(job.name, job.type),
    }
    await saveNewRecord(items, job.record, {
        values,
        insert: id => items.insert({ id, ...values, owner: userId }),
        change: (id, changed) =>
            items.update(id, draft => {
                Object.assign(draft, changed)
            }),
    })
}

/** Runs one job and keeps its row of the upload store. It gives true when the item is there. */
export async function runUpload(job: UploadJob, target: Target): Promise<boolean> {
    const rows = () => useUploadStore.getState()
    job.controller = new AbortController()
    const { signal } = job.controller
    rows().update(job.id, { status: 'pending', loaded: 0, errorMessage: undefined })
    try {
        await send(job, target, signal)
        rows().remove(job.id)
        return true
    } catch (error) {
        if (signal.aborted) {
            rows().remove(job.id)
            return false
        }
        log.warn('drive.upload', 'an upload failed', { error: errorToString(error) })
        rows().update(job.id, { status: 'error', errorMessage: errorToString(error) })
        return false
    }
}
