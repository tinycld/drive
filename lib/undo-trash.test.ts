import { describe, expect, it } from 'vitest'
import { undoTrash } from './undo-trash'

const item = (id: string) => ({ id, name: `${id}.txt`, isFolder: false })

function server(fails: { write?: boolean; calls?: string[] } = {}) {
    const sent: unknown[] = []
    return {
        sent,
        connection: {
            write: async (ops: unknown) => {
                if (fails.write) throw new Error('no')
                sent.push(ops)
            },
            call: async (_name: string, args: { item: string }) => {
                if (fails.calls?.includes(args.item)) throw new Error('no')
                sent.push(args.item)
                return {}
            },
        },
    }
}

const back = (id: string) => ({
    op: 'update',
    collection: 'drive/items',
    id,
    set: { trashed_at: null },
})

describe('undoTrash', () => {
    it('takes the own items back with one write, and the others one by one', async () => {
        const { connection, sent } = server()
        const lost = await undoTrash(connection, {
            own: [item('a'), item('b')],
            tree: [item('c')],
        })
        expect(lost).toEqual({ lost: [], unknown: [] })
        expect(sent).toEqual([[back('a'), back('b')], 'c'])
    })

    it('says for which items it is not known, after two lost answers', async () => {
        const noAnswer = async () => {
            throw Object.assign(new Error('no answer'), { code: 'unknown_outcome' })
        }
        const result = await undoTrash(
            { write: noAnswer, call: noAnswer },
            { own: [item('a')], tree: [item('c')] }
        )
        expect(result).toEqual({ lost: [], unknown: ['a.txt', 'c.txt'] })
    })

    it('names each item that did not come back, and goes on with the others', async () => {
        const { connection, sent } = server({ write: true, calls: ['c'] })
        const lost = await undoTrash(connection, {
            own: [item('a'), item('b')],
            tree: [item('c'), item('d')],
        })
        expect(lost).toEqual({ lost: ['a.txt', 'b.txt', 'c.txt'], unknown: [] })
        expect(sent).toEqual(['d'])
    })
})
