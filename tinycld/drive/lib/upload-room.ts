import { formatBytes } from '@tinycld/core/lib/format-utils'
import { log } from '@tinycld/core/lib/logger'
import { pb } from '@tinycld/core/lib/pocketbase'

// The largest file Drive accepts. Keep it the same as MAX_FILE_BYTES in
// pb-migrations/2040000032_drive_file_max_size.js: the server cuts off a
// larger file while it uploads, which the browser reports only as a network
// error.
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024 * 1024

interface StorageHeadroom {
    limited: boolean
    availableBytes: number
}

/**
 * The bytes the signed-in user may still store, or null when no ceiling
 * applies. Null also when the figure cannot be read: the server still refuses
 * a file that does not fit, so a failed read must not block an upload.
 */
export async function fetchAvailableBytes(): Promise<number | null> {
    try {
        const headroom = await pb.send<StorageHeadroom>('/api/storage-headroom', { method: 'GET' })
        return headroom.limited ? headroom.availableBytes : null
    } catch (err) {
        log.warn('drive.upload', 'storage headroom unavailable', { err })
        return null
    }
}

/** Why a file cannot be uploaded, or null when it fits. */
export function uploadRefusal(size: number, availableBytes: number | null): string | null {
    if (size > MAX_UPLOAD_BYTES) {
        return `File is ${formatBytes(size)}. The largest file you can upload is ${formatBytes(MAX_UPLOAD_BYTES)}.`
    }
    if (availableBytes === null || size <= availableBytes) return null
    if (availableBytes <= 0) return `File is ${formatBytes(size)}. You have no storage space left.`
    return `File is ${formatBytes(size)}. You have ${formatBytes(availableBytes)} of storage space left.`
}

/** Thrown for a file refused before upload; the message is shown to the user. */
export class UploadRefusedError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'UploadRefusedError'
    }
}
