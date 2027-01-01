// Rows that a spec makes with writes of the API, as the user who owns them. A spec uses this only for a state that is not
// what it tests: a share (drive has no screen that shares yet) and folders that a person had before
import { randomUUID } from 'node:crypto'
import { newUserId, type signInOnDevice } from '@tinycld/core/e2e-helpers'

export type Device = Awaited<ReturnType<typeof signInOnDevice>>

export type Op =
    | { op: 'insert'; collection: string; row: Record<string, unknown> }
    | { op: 'delete'; collection: string; id: string }

export async function write(as: Device, ...ops: Op[]) {
    const response = await as.fetch('/api/ferrobase/v1/records/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
        body: JSON.stringify({ ops }),
    })
    if (!response.ok) throw new Error(`the rows were not written: ${await response.text()}`)
}

export async function insert(as: Device, collection: string, values: Record<string, unknown>) {
    const id = newUserId()
    await write(as, { op: 'insert', collection, row: { id, ...values } })
    return id
}

export const folderRow = (name: string, owner: string, parent: string | null = null) => ({
    name,
    owner,
    parent,
    is_folder: true,
})
