import { UserError } from '@tinycld/core/client/lib/user-error'
import { describe, expect, test, vi } from 'vitest'
import { writeTree } from './tree-write'

const files = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ id: `f${i}`, isFolder: false }))
const timeout = Object.assign(new Error('too slow'), { code: 'hook_timeout' })
const shared = Object.assign(new Error('shared'), { reason: 'too_many_shared_items' })

function run(count: number, save: () => Promise<unknown>, isOnline = true) {
    const send = vi.fn(async (_part: { id: string }[]) => {})
    const result = writeTree({ items: files(count), save, send, isOnline })
    return { result, send }
}

describe('a write of a tree', () => {
    test('of a small selection is the normal write', async () => {
        const save = vi.fn(async () => {})
        const { result, send } = run(10, save, false)
        await expect(result).resolves.toMatchObject({ left: [], error: null })
        expect(save).toHaveBeenCalledOnce()
        expect(send).not.toHaveBeenCalled()
    })

    test.each([
        timeout,
        shared,
    ])('that the server refuses for its size goes in a call', async error => {
        const { result, send } = run(3, () => Promise.reject(error))
        await expect(result).resolves.toMatchObject({ error: null })
        expect(send).toHaveBeenCalledWith(files(3))
    })

    test('with another refusal stays refused', async () => {
        const refused = new Error('This is in the trash.')
        const { result, send } = run(3, () => Promise.reject(refused))
        await expect(result).rejects.toBe(refused)
        expect(send).not.toHaveBeenCalled()
    })

    test('of more than 10 items goes in a call at once', async () => {
        const save = vi.fn(async () => {})
        const { result, send } = run(11, save)
        await result
        expect(save).not.toHaveBeenCalled()
        expect(send).toHaveBeenCalledOnce()
    })

    test('of more than 10 items needs a connection', async () => {
        const save = vi.fn(async () => {})
        const { result, send } = run(11, save, false)
        await expect(result).rejects.toBeInstanceOf(UserError)
        await expect(result).rejects.toThrow('needs a connection')
        expect(save).not.toHaveBeenCalled()
        expect(send).not.toHaveBeenCalled()
    })

    test('that moves nothing gives each item as left, for their names', async () => {
        const refused = new Error('no')
        const result = writeTree({
            items: files(11),
            save: async () => {},
            send: () => Promise.reject(refused),
            isOnline: true,
        })
        const all = { moved: [], left: files(11), unknown: [], error: refused }
        await expect(result).resolves.toEqual(all)
    })
})
