// The words and the picture of the file of an item. A conversion cannot run in a write, so a job makes both
import { convert, type Db, files, hooks, jobs, log } from 'ferrobase:server'
import { z } from 'zod'
import { documentKindOf } from './document-kinds'
import { documentFormat, isBusy, isText, isUnreadable, readToConvert } from './documents'

const READ = 'drive.read-file'
// As the schema of `item_texts.body` and of `items.preview`
const WORDS_BYTES_AT_MOST = 1024 * 1024
const PICTURE_BYTES_AT_MOST = 5 * 1024 * 1024
const PICTURED = ['docx', 'xlsx', 'pptx', 'pdf']
// A payload has at most 256 KiB, and an id takes 29 bytes of it
const IDS_AT_MOST = 5_000
// The jobs that one run of the job of many items makes
const JOBS_AT_ONCE = 50
// Two tries of a file. The third run makes no conversion and stores no words
const LAST_RUN = 3
const BUSY_DELAY_MS = 60 * 1000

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

// A new file never shows the words or the picture of the old one: they go in its write, and not with the job, which
// can wait for the conversions before it
hooks.before('drive/items', 'update', async ({ record, old, db }) => {
    if (record.file === old.file) return
    if (record.preview === old.preview) record.preview = null
    const row = await textRowOf(db, record.id)
    if (row) await db.delete('drive/item_texts', row.id)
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

/** The item with a file that has no words yet, else null. */
async function toRead(db: Db, id: string) {
    const item = await db.get('drive/items', id, { fields: ['file', 'mime_type'] as const })
    if (!item) return null
    const row = await textRowOf(db, id)
    const file = item.file ?? ''
    // The file is read already, or there is no file and nothing to take away
    if (row ? row.file === file : file === '') return null
    return { file, type: item.mime_type ?? '' }
}

/** Stores the words and the picture of `file`, when it is still the file of the item. */
async function keep(db: Db, id: string, file: string, content: Content) {
    const isKept = await db.transaction(async tx => {
        const now = await tx.get('drive/items', id, { fields: ['file', 'preview'] as const })
        // With a file that came after the read, the job of that write reads it
        if (!now || (now.file ?? '') !== file) return false
        const values = { body: content.words, file }
        const old = await textRowOf(tx, id)
        if (old) await tx.update('drive/item_texts', old.id, values)
        else await tx.create('drive/item_texts', { item: id, ...values })
        // Only a picture that changes. A write moves the version of the item, also when it changes nothing, and a
        // WebDAV MOVE answers 409 when the row moved in both of its 2 tries (`run` in `copymove.rs` of Ferrobase, G240).
        // A file client does a MOVE just after a PUT, and the job of the size writes the item too
        if ((now.preview || null) !== content.preview) {
            await tx.update('drive/items', id, { preview: content.preview })
        }
        return true
    })
    if (!isKept && content.preview) await files.delete(content.preview)
}

/**
 * One try of one file. A run that ends in a throw or at a limit of time or memory cannot say so, and runs again. So the
 * last run does not try: it stores no words, and the file does not run again.
 */
async function readFile(db: Db, id: string, attempt: number) {
    const found = await toRead(db, id)
    if (!found) return
    const { file, type } = found
    if (attempt >= LAST_RUN) {
        log.warn('drive.read', 'a file could not be read', { item: id })
        return keep(db, id, file, NOTHING)
    }
    try {
        await keep(db, id, file, file ? await contentOf(id, file, type) : NOTHING)
    } catch (error) {
        if (!isBusy(error)) throw error
        // A new job: a wait for a worker is no try of the file
        await jobs.enqueue(READ, { ids: [id] }, { delay: BUSY_DELAY_MS })
    }
}

jobs.define<z.infer<typeof readArgs>>(
    READ,
    async ({ payload, job, db }) => {
        const { ids } = readArgs.parse(payload)
        const [first] = ids
        if (ids.length === 1 && first) return readFile(db, first, job.attempt)
        // One job for each item, so a file that fails holds up no other
        for (const id of ids.slice(0, JOBS_AT_ONCE)) {
            await jobs.enqueue(READ, { ids: [id] }, { key: `read:${id}` })
        }
        const rest = ids.slice(JOBS_AT_ONCE)
        if (rest.length > 0) await jobs.enqueue(READ, { ids: rest })
    },
    // One conversion at one time
    { concurrency: 1, attempts: LAST_RUN }
)
