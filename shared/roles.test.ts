import { describe, expect, test } from 'vitest'
import { canWrite, ITEM_ROLES, SHARE_ROLES, strongestRole } from './roles'

describe('the roles of an item', () => {
    test('the strongest role wins, in any order', () => {
        expect(strongestRole(['viewer', 'editor', 'commentor'])).toBe('editor')
        expect(strongestRole(['editor', 'owner'])).toBe('owner')
        expect(strongestRole(['viewer', 'commentor'])).toBe('commentor')
        expect(strongestRole([])).toBeNull()
    })

    test('only an owner and an editor write', () => {
        expect(ITEM_ROLES.filter(canWrite)).toEqual(['owner', 'editor'])
    })

    test('a share cannot give the role owner', () => {
        expect(SHARE_ROLES).not.toContain('owner')
    })
})
