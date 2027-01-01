import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { type UploadingFile, useUploadStore } from '@tinycld/core/client/file-viewer/upload-store'
import { errorToString } from '@tinycld/core/client/lib/errors'
import { log } from '@tinycld/core/client/lib/logger'
import { useStorageHeadroom } from '@tinycld/core/client/lib/quota/use-storage-headroom'
import { useFiles } from '@tinycld/core/client/lib/use-files'
import { uploadRefusal } from '@tinycld/core/shared/lib/quota/upload-refusal'
import {
    type FolderJob,
    folderJob,
    makeFolder,
    runUpload,
    type Target,
    type UploadJob,
    uploadJob,
} from '../lib/upload-run'
import type { DroppedEntry } from '../lib/upload-tree'
import { planTree } from '../lib/upload-tree'
import schema from '../schema'
import { uploadJobs } from '../stores/upload-jobs-store'

/** The scope of the uploads into a folder in the upload store of core. */
export const uploadScope = (folder: string | null) => folder ?? 'drive-top'

interface PickedUpload {
    file: UploadJob['file']
    name: string
    type: string
    size: number
}

const rowOf = (id: string, name: string, size: number, root: string | null): UploadingFile => ({
    id,
    name,
    size,
    scopeId: uploadScope(root),
    loaded: 0,
    status: 'pending',
})

/** The uploads into one folder. Null is My Files. */
export function useUploads(folder: string | null) {
    const items = usePackage('drive').collection(schema.items)
    const { uploadFile } = useFiles()
    const { userId } = useFerrobase()
    const { availableBytes, refresh } = useStorageHeadroom()
    const target: Target | null = userId ? { items, uploadFile, userId } : null

    /** Starts the jobs that fit in the storage, each with the room that the ones before it left. */
    async function start(jobs: UploadJob[]) {
        if (!target) return
        let room = availableBytes
        const running = jobs.map(job => {
            const refusal = uploadRefusal(job.size, { availableBytes: room, maxFileBytes: null })
            if (refusal) {
                useUploadStore.getState().update(job.id, { status: 'error', errorMessage: refusal })
                return Promise.resolve(false)
            }
            if (room !== null) room -= job.size
            return runUpload(job, target)
        })
        const done = await Promise.all(running)
        done.forEach((isDone, index) => {
            if (isDone) uploadJobs().delete(jobs[index].id)
        })
        refresh()
    }

    function queue(jobs: UploadJob[], names: string[]) {
        for (const job of jobs) uploadJobs().set(job.id, job)
        useUploadStore
            .getState()
            .add(jobs.map((job, index) => rowOf(job.id, names[index], job.size, folder)))
        void start(jobs)
    }

    function add(files: PickedUpload[]) {
        const jobs = files.map(file => uploadJob(file, null, folder))
        queue(
            jobs,
            jobs.map(job => job.name)
        )
    }

    /** The folders of a dropped tree come first, and then the files. One failure does not stop the others. */
    async function addTree(entries: DroppedEntry[]) {
        if (!target) return
        const plan = planTree(entries)
        const folders = new Map<string, FolderJob>()
        const folderOf = (path: string | null) =>
            path === null ? null : (folders.get(path) ?? null)
        for (const { path, name, parentPath } of plan.folders) {
            folders.set(path, folderJob(name, folderOf(parentPath), folder))
        }
        // A folder with a file is made by its file, which also shows a failure. This makes the empty ones too
        const made = [...folders.values()].map(job =>
            makeFolder(job, target).catch(error => {
                log.warn('drive.upload', 'a folder was not made', { error: errorToString(error) })
            })
        )
        const jobs = plan.files.map(({ file, name, parentPath }) =>
            uploadJob(
                { file, name, type: file.type, size: file.size },
                folderOf(parentPath),
                folder
            )
        )
        queue(
            jobs,
            plan.files.map(file => file.path)
        )
        await Promise.all(made)
    }

    function retry(id: string) {
        const job = uploadJobs().get(id)
        if (job) void start([job])
    }

    function cancel(id: string) {
        uploadJobs().get(id)?.controller.abort()
        uploadJobs().delete(id)
        useUploadStore.getState().remove(id)
    }

    return { add, addTree, retry, cancel }
}
