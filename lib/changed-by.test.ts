import { describe, expect, it } from 'vitest'
import { changedBy } from './changed-by'

const version = (number: number, ...names: string[]) => ({
    id: `v${number}`,
    number,
    created_by: null,
    editors: names.map(name => ({ user: name, name })),
})

const versions = [version(3, 'cat', 'ann'), version(2, 'bob'), version(1, 'ann')]
const namesOf = (plan: Parameters<typeof changedBy>[1]) =>
    changedBy(versions, plan).map(editor => editor.name)

describe('changedBy', () => {
    it('names nobody when the version shows with no compare', () => {
        expect(namesOf({ previewId: 'v3', compare: 'none' })).toEqual([])
    })

    it('names the people of the range of each compare, one time each', () => {
        expect(namesOf({ previewId: 'v2', compare: 'previous' })).toEqual(['bob'])
        expect(namesOf({ previewId: 'v1', compare: 'current' })).toEqual(['bob', 'cat', 'ann'])
        expect(namesOf({ previewId: 'v3', compare: 'versions', otherId: 'v1' })).toEqual([
            'bob',
            'cat',
            'ann',
        ])
    })

    it('names who made a version that has no editors', () => {
        const uploaded = [{ id: 'u', number: 1, created_by: 'dan', editors: null }]
        expect(changedBy(uploaded, { previewId: 'u', compare: 'previous' })).toEqual([
            { user: 'dan', name: '' },
        ])
    })
})
