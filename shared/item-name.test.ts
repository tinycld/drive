import { describe, expect, test } from 'vitest'
import { isItemName, safeName } from './name'

describe('the name of an item', () => {
    test('is no path', () => {
        for (const name of ['a/b', '/', '.', '..']) expect(isItemName(name)).toBe(false)
        for (const name of ['a', '...', '.hidden', 'a..b', 'a\\b']) {
            expect(isItemName(name)).toBe(true)
        }
    })

    test('from a program gets "_" in place of what it cannot have', () => {
        expect(safeName('a/b/c.txt')).toBe('a_b_c.txt')
        expect([safeName('.'), safeName('..')]).toEqual(['_', '_'])
        expect(safeName('.hidden')).toBe('.hidden')
    })
})
