// The limit of a copy. A test server takes no upload of this size, so the files here are only their sizes
import { describe, expect, test } from 'vitest'
import { COPY_BYTES_AT_MOST, copyStoredFiles, type Files } from './copy-file'

function filesOf(sizes: Record<string, number>) {
    const made: string[] = []
    const files = {
        async get(id: string) {
            const file = { id, size: sizes[id] ?? 0, type: 'text/plain', name: id }
            return { file, body: new Response('').body }
        },
        async put(_: unknown, { name }: { name: string }) {
            made.push(name)
            return { id: `copy of ${name}`, size: sizes[name] ?? 0, type: 'text/plain', name }
        },
    }
    return { files: files as unknown as Files, made }
}

describe('the limit of a copy', () => {
    test('copies at the limit are made', async () => {
        const fake = filesOf({ a: COPY_BYTES_AT_MOST - 1, b: 1 })
        expect(await copyStoredFiles(fake.files, ['a', 'b'])).toHaveLength(2)
    })

    test('over the limit together, nothing is copied', async () => {
        const fake = filesOf({ a: COPY_BYTES_AT_MOST - 1, b: 2 })
        expect(await copyStoredFiles(fake.files, ['a', 'b'])).toBeNull()
        expect(fake.made).toEqual([])
    })
})
