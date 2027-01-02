import { expect, test } from 'vitest'
import { afterEarlier, notePlace, placeOf, takeBack } from './item-queue'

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

// The client sends its writes in order, so a run behind an offline write needs no wait
test('a run does not wait for a write that is in the queue of the client, only while it is there', async () => {
    const write = held()
    const order: string[] = []
    let isOffline = true
    const one = afterEarlier(
        ['d'],
        async () => {
            await write.done
            order.push('write')
        },
        () => isOffline
    )
    await afterEarlier(['d'], async () => order.push('offline'))
    isOffline = false
    const three = afterEarlier(['d'], async () => order.push('online'))
    await Promise.resolve()
    expect(order).toEqual(['offline'])
    write.end()
    await Promise.all([one, three])
    expect(order).toEqual(['offline', 'write', 'online'])
})

test('"Stop" takes back the runs that wait, and not the one that runs', async () => {
    const first = held()
    const order: string[] = []
    const one = afterEarlier(['e'], async () => {
        await first.done
        return order.push('first')
    })
    const two = afterEarlier(['e'], async () => order.push('second'))
    expect(takeBack(['e'])).toEqual(new Set(['e']))
    first.end()
    expect(await one).toBe(1)
    expect(await two).toBeUndefined()
    expect(order).toEqual(['first'])
})

test('"Stop" takes back only its items of a run that waits, and the run goes on with the others', async () => {
    const first = held()
    const one = afterEarlier(['g'], () => first.done)
    const two = afterEarlier(['g', 'h'], async taken => ['g', 'h'].filter(id => !taken.has(id)))
    expect(takeBack(['g'])).toEqual(new Set(['g']))
    // A second press takes nothing more
    expect(takeBack(['g'])).toEqual(new Set())
    first.end()
    await one
    expect(await two).toEqual(['h'])
})

test('a run that waits says so until it starts', async () => {
    const first = held()
    const seen: string[] = []
    const wait = () => {
        seen.push('waits')
        return () => seen.push('goes')
    }
    const one = afterEarlier(['i'], () => first.done, undefined, wait)
    const two = afterEarlier(['i'], async () => seen.push('runs'), undefined, wait)
    expect(seen).toEqual(['waits'])
    first.end()
    await Promise.all([one, two])
    expect(seen).toEqual(['waits', 'goes', 'runs'])
})

test('a queued run knows where an earlier one puts an item, while one of them is there', async () => {
    const first = held()
    const item = { id: 'f', parent: 'old' }
    const one = afterEarlier(['f'], async () => {
        notePlace(['f'], 'new')
        await first.done
    })
    const two = afterEarlier(['f'], async () => placeOf(item))
    first.end()
    await one
    expect(await two).toBe('new')
    // With no run, the item says it
    await Promise.resolve()
    expect(placeOf(item)).toBe('old')
})
