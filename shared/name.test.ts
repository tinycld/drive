import { describe, expect, test } from 'vitest'
import { freeName, numberedBase } from './name'

const taken = (...names: string[]) => new Set(names)

describe('a free name', () => {
    test('a name that nobody has stays', () => {
        expect(freeName('a.txt', taken('b.txt'))).toBe('a.txt')
    })

    test('gets the lowest free number before the extension', () => {
        expect(freeName('a.txt', taken('a.txt'))).toBe('a (1).txt')
        expect(freeName('a.txt', taken('a.txt', 'a (1).txt', 'a (3).txt'))).toBe('a (2).txt')
    })

    test('with no extension, a leading dot and two dots', () => {
        expect(freeName('a', taken('a'))).toBe('a (1)')
        expect(freeName('.env', taken('.env'))).toBe('.env (1)')
        expect(freeName('a.tar.gz', taken('a.tar.gz'))).toBe('a.tar (1).gz')
    })

    test('a name that ends in a number gets a second one', () => {
        expect(freeName('a (1).txt', taken('a (1).txt'))).toBe('a (1) (1).txt')
    })

    test('a long name', () => {
        const name = 'x'.repeat(500)
        expect(freeName(name, taken(name))).toBe(`${name} (1)`)
    })

    test('another letter case is another name', () => {
        expect(freeName('A.txt', taken('a.txt'))).toBe('A.txt')
    })

    test('with 1,000 numbers taken there is no name', () => {
        const all = Array.from({ length: 1000 }, (_, at) => `a (${at + 1}).txt`)
        expect(freeName('a.txt', taken('a.txt', ...all))).toBeNull()
    })

    test('the start of the numbered names', () => {
        expect(numberedBase('a.txt')).toBe('a (')
        expect(numberedBase('a')).toBe('a (')
    })
})
