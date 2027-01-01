import { expect, test } from 'vitest'
import { mergeStrays } from './merge-strays'

test('a stray item that is in the list too shows one time', () => {
    const listed = [{ id: 'a' }, { id: 'moved' }]
    const strays = [{ id: 'moved' }, { id: 'b' }]
    expect(mergeStrays(listed, strays).map(row => row.id)).toEqual(['a', 'moved', 'b'])
})
