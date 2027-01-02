import { expect, test } from 'vitest'
import { afterEarlier } from './item-queue'

const held = () => {
    let end = () => {}
    const done = new Promise<void>(resolve => {
        end = resolve
    })
    return { done, end }
}

test('a run waits for an earlier run of the same item, also a failed one, and no other waits', async () => {
    const first = held()
    const order: string[] = []
    const one = afterEarlier(['a', 'b'], async () => {
        await first.done
        order.push('first')
        throw new Error('no')
    })
    const two = afterEarlier(['b'], async () => order.push('second'))
    await afterEarlier(['c'], async () => order.push('other'))
    first.end()
    await expect(one).rejects.toThrow('no')
    await two
    expect(order).toEqual(['other', 'first', 'second'])
})
