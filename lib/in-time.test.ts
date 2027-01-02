import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { inTime } from './in-time'

describe('inTime', () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    it('gives the answer that comes in the time', async () => {
        await expect(inTime(Promise.resolve('here'), 10)).resolves.toBe('here')
        expect(vi.getTimerCount()).toBe(0)
    })

    it('fails when no answer comes in the time', async () => {
        const answer = inTime(new Promise(() => undefined), 10)
        const failed = expect(answer).rejects.toThrow('No answer in 10 ms')
        await vi.advanceTimersByTimeAsync(10)
        await failed
    })
})
