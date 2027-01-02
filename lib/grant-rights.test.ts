import { expect, test } from 'vitest'
import { rightsOfGrants } from './grant-rights'

const row = (item: string, role: string, share: string | null, canWrite: boolean) => ({
    item,
    role,
    share,
    can_write: canWrite,
})

const ROWS = [
    // The row of the owner of a tree: no share
    row('own', 'owner', null, true),
    row('edit', 'editor', 'one', true),
    row('view', 'viewer', 'two', false),
]

test('a member has the right of each row', () => {
    const rights = rightsOfGrants(ROWS, false)
    expect([...rights.writable]).toEqual(['own', 'edit'])
    expect([...rights.treeOwned]).toEqual(['own'])
})

// As `server/guest-share.ts`: only a row of a share counts
test('a guest has the right of the rows of shares only', () => {
    const rights = rightsOfGrants(ROWS, true)
    expect([...rights.writable]).toEqual(['edit'])
    expect([...rights.treeOwned]).toEqual([])
    expect([...rights.shared]).toEqual(['edit', 'view'])
})
