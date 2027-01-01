import { describe, expect, it } from 'vitest'
import { trashPlan } from './trash-plan'

const item = (id: string, ownerId: string) => ({ id, name: id, ownerId })

describe('trashPlan', () => {
    it('splits the items by who can take them back', () => {
        const mine = item('mine', 'me')
        const inMyTree = item('inMyTree', 'other')
        const theirs = item('theirs', 'other')
        const plan = trashPlan([mine, inMyTree, theirs], 'me', new Set(['inMyTree']))
        expect(plan).toEqual({ own: [mine], tree: [inMyTree], lost: [theirs] })
    })

    it('has nothing lost for own items', () => {
        expect(trashPlan([item('a', 'me')], 'me', new Set()).lost).toEqual([])
    })
})
