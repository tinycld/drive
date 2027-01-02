import { describe, expect, test } from 'vitest'
import { storageText } from './storage-text'

const GB = 1024 ** 3

describe('the storage line', () => {
    test('with no limit of the person it says the use', () => {
        expect(storageText(1.5 * GB, null)).toBe('1.50 GB used')
    })

    test('with a limit it says both', () => {
        expect(storageText(GB / 4, 10 * GB)).toBe('0.25 GB of 10 GB used')
    })
})
