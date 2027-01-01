// The one place that copies a stored file. A file is never attached two times, so a version needs a file of its own.
// Until G158 closes (a copy with no bytes through JavaScript), the copy reads the stream and puts it again.
import type { files as filesOfServer } from 'ferrobase:server'

export type Files = Pick<typeof filesOfServer, 'get' | 'put' | 'delete'>

/**
 * The most bytes that one call copies. Measured on 2027-01-01 (Apple Silicon, local disk, load 16 to 41): 256 MiB took
 * 0.4 to 0.7 s, and 1 GiB 1.6 to 6.9 s, in a route and in a job, with no rise of the memory of the server. A call and a
 * job have the same limits (10 s of CPU, 30 s in all), so a job has no more room. The limit keeps a factor of 4 for a
 * slow server.
 */
export const COPY_BYTES_AT_MOST = 1024 ** 3

/** A new file with the same bytes, name and type. No record holds it yet. */
export async function copyStoredFile(files: Files, id: string) {
    const { file, body } = await files.get(id)
    return files.put(body, { name: file.name, type: file.type })
}

async function sizeOf(files: Files, id: string) {
    const { file, body } = await files.get(id)
    await body.cancel()
    return file.size
}

/** A copy of each file, or null when they are over the limit together: then nothing is copied. */
export async function copyStoredFiles(
    files: Files,
    ids: readonly string[],
    bytesAtMost = COPY_BYTES_AT_MOST
) {
    let bytes = 0
    for (const id of ids) bytes += await sizeOf(files, id)
    if (bytes > bytesAtMost) return null

    const copies: Awaited<ReturnType<typeof copyStoredFile>>[] = []
    for (const id of ids) copies.push(await copyStoredFile(files, id))
    return copies
}
