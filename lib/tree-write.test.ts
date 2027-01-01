import { UserError } from '@tinycld/core/client/lib/user-error'
import { describe, expect, test, vi } from 'vitest'
import { writeTree } from './tree-write'

const timeout = Object.assign(new Error('too slow'), { code: 'hook_timeout' })
const connectionOf = (call: () => Promise<unknown>) =>
    ({ call: vi.fn(call) }) as unknown as Parameters<typeof writeTree>[0]['connection']

const run = (error: unknown, call: () => Promise<unknown>) =>
    writeTree({
        connection: connectionOf(call),
        write: 'trash',
        items: ['a'],
        save: () => Promise.reject(error),
    })

describe('a write of a tree', () => {
    test('one that did not end in time says how often the files are shared', async () => {
        const failed = run(timeout, async () => ({ count: 12000 }))
        await expect(failed).rejects.toBeInstanceOf(UserError)
        await expect(failed).rejects.toThrow('shared 12,000 times in total')
    })

    test('with no count, the text still says what to do', async () => {
        const failed = run(timeout, async () => Promise.reject(new Error('offline')))
        await expect(failed).rejects.toThrow('shared very many times')
    })

    test('another error stays as it is', async () => {
        const refused = new Error('This is in the trash.')
        await expect(run(refused, async () => ({ count: 1 }))).rejects.toBe(refused)
    })
})

describe('a write of several items', () => {
    const items = ['a', 'b']

    test('one that did not end in time says that nothing changed', async () => {
        const call = vi.fn(async () => ({ count: 1 }))
        const failed = writeTree({
            connection: connectionOf(call),
            write: 'move',
            items,
            save: () => Promise.reject(timeout),
        })
        await expect(failed).rejects.toThrow('Nothing changed. Take fewer items.')
    })

    test('another error stays as it is', async () => {
        const refused = new Error('This is in the trash.')
        const failed = writeTree({
            connection: connectionOf(async () => ({ count: 1 })),
            write: 'move',
            items,
            save: () => Promise.reject(refused),
        })
        await expect(failed).rejects.toBe(refused)
    })
})
