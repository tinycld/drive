import { describe, expect, it } from 'vitest'
import { comparePlan, renderPath } from './compare-mode'

const first = { id: 'a', number: 1 }
const third = { id: 'c', number: 3 }

describe('comparePlan', () => {
    it('shows the selected version in the chosen way', () => {
        expect(comparePlan(third, undefined, 'none')).toEqual({ previewId: 'c', compare: 'none' })
        expect(comparePlan(third, third, 'current')).toEqual({
            previewId: 'c',
            compare: 'current',
        })
    })

    it('shows the newer of two versions with the changes from the older one', () => {
        const plan = { previewId: 'c', compare: 'versions', otherId: 'a' }
        expect(comparePlan(third, first, 'none')).toEqual(plan)
        expect(comparePlan(first, third, 'previous')).toEqual(plan)
    })
})

describe('renderPath', () => {
    it('gives the route of each way', () => {
        const base = '/api/drive/versions'
        expect(renderPath({ previewId: 'c', compare: 'none' })).toBe(`${base}/render?version=c`)
        expect(renderPath({ previewId: 'c', compare: 'previous' })).toBe(
            `${base}/compare?version=c`
        )
        expect(renderPath({ previewId: 'c', compare: 'current' })).toBe(
            `${base}/compare?version=c&with=current`
        )
        expect(renderPath({ previewId: 'c', compare: 'versions', otherId: 'a' })).toBe(
            `${base}/compare?version=c&with=a`
        )
    })
})
