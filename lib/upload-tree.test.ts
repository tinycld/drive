import { describe, expect, test } from 'vitest'
import { planTree } from './upload-tree'

const file = (name: string) => new File(['x'], name)

describe('planTree', () => {
    test('puts each folder after its parent', () => {
        const plan = planTree([
            { path: 'a/b/c', file: null },
            { path: 'a', file: null },
            { path: 'a/b', file: null },
        ])
        expect(plan.folders).toEqual([
            { path: 'a', name: 'a', parentPath: null },
            { path: 'a/b', name: 'b', parentPath: 'a' },
            { path: 'a/b/c', name: 'c', parentPath: 'a/b' },
        ])
        expect(plan.files).toEqual([])
    })

    test('gives each file the path of its folder, and null for a file beside the folders', () => {
        const inner = file('one.txt')
        const outer = file('two.txt')
        const plan = planTree([
            { path: 'a', file: null },
            { path: 'a/one.txt', file: inner },
            { path: 'two.txt', file: outer },
        ])
        expect(plan.files).toEqual([
            { path: 'a/one.txt', name: 'one.txt', parentPath: 'a', file: inner },
            { path: 'two.txt', name: 'two.txt', parentPath: null, file: outer },
        ])
    })
})

test('only a folder with no file below it is empty', () => {
    const file = new File([], 'a.txt')
    const plan = planTree([
        { path: 'top', file: null },
        { path: 'top/full', file: null },
        { path: 'top/full/a.txt', file },
        { path: 'top/empty', file: null },
        { path: 'top/fully', file: null },
    ])
    expect(plan.emptyFolders.map(folder => folder.path)).toEqual(['top/empty', 'top/fully'])
})
