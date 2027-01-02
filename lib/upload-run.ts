// The upload of one file or folder: the bytes first, then the item with the id of the stored file. The id of the item
// is made before the first try, so a second try after a lost answer makes no second item
import { type FerrobaseCollection, FerrobaseError } from '@ferrobase/client'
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
import { safeName } from '@tinycld/drive/shared/name'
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
    /** Of the drop of a folder tree, for the empty folders of that drop. */
    drop?: AbortController
}

const newRecord = () => {
    const record = makeNewRecord()
    return { record, id: record.store.getState().id }
}

export function folderJob(name: string, folder: FolderJob | null, root: string | null): FolderJob {
    return { name: safeName(name.normalize('NFC')), folder, root, ...newRecord(), made: null }
}

interface NewFile {
    file: UploadFile
    name: string
    type: string
    size: number
}

export function uploadJob(
    file: NewFile,
    folder: FolderJob | null,
    root: string | null,
    drop?: AbortController
): UploadJob {
    return {
        ...file,
        drop,
        name: safeName(file.name.normalize('NFC')),
        folder,
        root,
        ...newRecord(),
        fileId: null,
        controller: new AbortController(),
    }
}

async function insertFolder(
    job: FolderJob,
    parent: string | null,
    target: Target
): Promise<string> {
    const { items, userId } = target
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

// Each folder is made one time, and many files can wait for it
function makeFolder(job: FolderJob, parent: string | null, target: Target): Promise<string> {
    job.made ??= insertFolder(job, parent, target).catch(error => {
        job.made = null
        throw error
    })
    return job.made
}

/**
 * Makes the folder of a dropped tree, and the folders above it first. A cancel stops before the next folder. With no
 * folder it gives `root`.
 */
export async function folderFor(
    job: FolderJob | null,
    root: string | null,
    target: Target,
    signal?: AbortSignal
): Promise<string | null> {
    if (!job) return root
    const parent = await folderFor(job.folder, root, target, signal)
    signal?.throwIfAborted()
    return makeFolder(job, parent, target)
}

/**
 * Makes the folders of a drop that have no file, one at a time, so that an abort of `signal` stops the rest. One failure
 * goes to `failed` and does not stop the others.
 */
export async function makeEmptyFolders(
    folders: FolderJob[],
    root: string | null,
    target: Target,
    signal: AbortSignal,
    failed: (error: unknown) => void
): Promise<void> {
    for (const folder of folders) {
        if (signal.aborted) return
        try {
            await folderFor(folder, root, target, signal)
        } catch (error) {
            if (!signal.aborted) failed(error)
        }
    }
}

// The server deletes a stored file that no item has after some time. It answers so for each file that cannot be attached
const isGoneFile = (error: unknown) =>
    error instanceof FerrobaseError && error.code === 'invalid_row' && error.field === 'file'

async function storeFile(job: UploadJob, target: Target, signal: AbortSignal) {
    const onProgress = throttleProgress(loaded =>
        useUploadStore.getState().update(job.id, { status: 'uploading', loaded })
    )
    const stored = await target.uploadFile(job.file, { onProgress, signal })
    signal.throwIfAborted()
    return stored.id
}

async function saveItem(job: UploadJob, parent: string | null, target: Target) {
    const { items, userId } = target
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

async function send(job: UploadJob, target: Target, signal: AbortSignal) {
    const parent = await folderFor(job.folder, job.root, target, signal)
    signal.throwIfAborted()
    const isStored = job.fileId !== null
    job.fileId ??= await storeFile(job, target, signal)
    try {
        await saveItem(job, parent, target)
    } catch (error) {
        // Only a file of an earlier try can be too old
        if (!isStored || !isGoneFile(error)) throw error
        job.fileId = await storeFile(job, target, signal)
        await saveItem(job, parent, target)
    }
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
