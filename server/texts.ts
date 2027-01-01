// The words and the picture of the file of an item. A conversion cannot run in a write, so a job makes both
import { convert, type Db, files, hooks, jobs, log } from 'ferrobase:server'
import { z } from 'zod'
import { documentKindOf } from './document-kinds'
import { documentFormat, isText, isUnreadable, readToConvert } from './documents'

const READ = 'drive.read-file'
// As the schema of `item_texts.body` and of `items.preview`
const WORDS_BYTES_AT_MOST = 1024 * 1024
const PICTURE_BYTES_AT_MOST = 5 * 1024 * 1024
const PICTURED = ['docx', 'xlsx', 'pptx', 'pdf']
// A payload has at most 256 KiB, and an id takes 29 bytes of it
const IDS_AT_MOST = 5_000
// The jobs that one run of the job of many items makes
const JOBS_AT_ONCE = 50

const readArgs = z.object({ ids: z.array(z.string().min(1)).min(1) })

hooks.beforeCommit('drive/items', async ({ changes }) => {
    const ids: string[] = []
    for (const { record, old } of changes) {
        if (record === null) continue
        const isNewContent = old === null ? record.file : record.file !== old.file
        if (isNewContent) ids.push(record.id)
    }
    for (let at = 0; at < ids.length; at += IDS_AT_MOST) {
        await jobs.enqueue(READ, { ids: ids.slice(at, at + IDS_AT_MOST) })
    }
})

/** At most the first 1 MiB of these bytes as text, which ends at a full character. */
function cutText(bytes: Uint8Array): string {
    let end = Math.min(bytes.length, WORDS_BYTES_AT_MOST)
    // A byte of `10xxxxxx` goes on with a character, which so starts before the cut
    while (end < bytes.length && end > 0 && ((bytes[end] ?? 0) & 0xc0) === 0x80) end -= 1
    const text = new TextDecoder().decode(bytes.subarray(0, end)).replaceAll('\u0000', '')
    // Bytes that are no UTF-8 give a replacement character of 3 bytes each
    const again = encoded(text)
    return again.length > WORDS_BYTES_AT_MOST ? cutText(again) : text
}

/** The first 1 MiB of a stored file of text. The file can be larger than the memory of the job. */
async function startOf(id: string) {
    const { body } = await files.get(id)
    // One byte more shows whether the cut takes a character apart
    const bytes = new Uint8Array(WORDS_BYTES_AT_MOST + 1)
    let length = 0
    const reader = body.getReader()
    while (length < bytes.length) {
        const { value, done } = await reader.read()
        if (done) break
        const part = value.subarray(0, bytes.length - length)
        bytes.set(part, length)
        length += part.length
    }
    await reader.cancel()
    return cutText(bytes.subarray(0, length))
}

/** The words of a document. They go through a stored file: a large sheet has more words than the memory of the job. */
async function convertedWords(bytes: Uint8Array<ArrayBuffer>, from: string) {
    const { file } = await convert.file(bytes, { from, to: 'txt', store: {} })
    try {
        return await startOf(file.id)
    } finally {
        await files.delete(file.id)
    }
}

/** The stored picture of the first page, or null when it is too large for the item. */
async function pictureOf(bytes: Uint8Array<ArrayBuffer>, from: string) {
    const { file } = await convert.file(bytes, {
        from,
        to: 'png',
        store: { name: 'preview.png' },
    })
    if (file.size <= PICTURE_BYTES_AT_MOST) return file.id
    await files.delete(file.id)
    return null
}

/** What a conversion gives, or `none` when it cannot read the file. A busy server fails the run. */
async function readable<T>(item: string, none: T, run: () => Promise<T>) {
    try {
        return await run()
    } catch (error) {
        if (!isUnreadable(error)) throw error
        log.warn('drive.read', 'a file could not be read', { item })
        return none
    }
}

interface Content {
    words: string
    preview: string | null
}

const NOTHING: Content = { words: '', preview: null }

async function contentOf(item: string, file: string, type: string): Promise<Content> {
    const ofKind = documentKindOf(type)?.text
    if (ofKind) return { ...NOTHING, words: cutText(encoded(await ofKind({ file, state: null }))) }

    const format = documentFormat(type)
    if (!format && !isText(type)) return NOTHING
    const bytes = await readToConvert(file)
    if (bytes === null) return NOTHING
    if (!format) return { ...NOTHING, words: cutText(bytes) }
    return {
        words: await readable(item, '', () => convertedWords(bytes, format)),
        preview: PICTURED.includes(format)
            ? await readable(item, null, () => pictureOf(bytes, format))
            : null,
    }
}

const encoded = (text: string) => new TextEncoder().encode(text)

const textRowOf = async (db: Pick<Db, 'find'>, item: string) => {
    const [row] = await db.find('drive/item_texts', {
        where: { item: { _eq: item } },
        fields: ['file'],
        limit: 1,
    })
    return row
}

async function readFile(db: Db, id: string) {
    const item = await db.get('drive/items', id, { fields: ['file', 'mime_type'] as const })
    if (!item) return
    const row = await textRowOf(db, id)
    const file = item.file ?? ''
    // The file is read already, or there is no file and nothing to take away
    if (row ? row.file === file : file === '') return

    const content = file ? await contentOf(id, file, item.mime_type ?? '') : NOTHING
    const isKept = await db.transaction(async tx => {
        const now = await tx.get('drive/items', id, { fields: ['file'] as const })
        // With a file that came after the read, the job of that write reads it
        if (!now || (now.file ?? '') !== file) return false
        const values = { body: content.words, file }
        const old = await textRowOf(tx, id)
        if (old) await tx.update('drive/item_texts', old.id, values)
        else await tx.create('drive/item_texts', { item: id, ...values })
        await tx.update('drive/items', id, { preview: content.preview })
        return true
    })
    if (!isKept && content.preview) await files.delete(content.preview)
}

jobs.define<z.infer<typeof readArgs>>(
    READ,
    async ({ payload, db }) => {
        const { ids } = readArgs.parse(payload)
        const [first] = ids
        if (ids.length === 1 && first) return readFile(db, first)
        // One job for each item, so a file that fails holds up no other
        for (const id of ids.slice(0, JOBS_AT_ONCE)) {
            await jobs.enqueue(READ, { ids: [id] }, { key: `read:${id}` })
        }
        const rest = ids.slice(JOBS_AT_ONCE)
        if (rest.length > 0) await jobs.enqueue(READ, { ids: rest })
    },
    // One conversion at one time. The retries of a busy server go over more than an hour
    { concurrency: 1, attempts: 12 }
)
