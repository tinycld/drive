import { describe, expect, test } from 'vitest'
import { planZip, safeSegment, type ZipRow } from './zip-plan'

let ids = 0
function row(name: string, values: Partial<ZipRow> = {}): ZipRow {
    ids += 1
    const id = `i${ids}`
    return { id, name, parent: 'root', isFolder: false, file: `f-${id}`, updated: null, ...values }
}

const pathsOf = (rows: ZipRow[]) => planZip('root', rows).map(entry => entry.path)

describe('safeSegment', () => {
    test.each([
        ['..', '_'],
        ['.', '_'],
        ['.. .', '_'],
        ['   ', '_'],
        ['../../etc/passwd', '.._.._etc_passwd'],
        ['/absolute', '_absolute'],
        ['C:\\windows', 'C__windows'],
        ['a\u0000b\nc', 'a_b_c'],
        ['half\ud800', 'half_'],
        ['trailing. . ', 'trailing'],
        ['.env', '.env'],
    ])('%j is %j', (name, safe) => {
        expect(safeSegment(name)).toBe(safe)
    })

    test('a name that is too long keeps its extension, and no half of a character', () => {
        const safe = safeSegment(`${'😀'.repeat(100)}.txt`)
        expect(safe).toBe(`${'😀'.repeat(49)}.txt`)
        expect(new Blob([safe]).size).toBeLessThanOrEqual(200)
    })
})

describe('planZip', () => {
    test('has each file in its folder, and each folder', () => {
        const sub = row('sub', { isFolder: true, file: null })
        const empty = row('empty', { isFolder: true, file: null, parent: sub.id })
        const rows = [row('a.txt'), sub, empty, row('b.txt', { parent: sub.id })]
        expect(pathsOf(rows)).toEqual(['a.txt', 'sub/', 'sub/empty/', 'sub/b.txt'])
    })

    test('gives equal names their own path, also NFC, NFD and another case', () => {
        const rows = [
            row('caf\u00e9.txt'),
            row('cafe\u0301.txt'),
            row('CAF\u00c9.txt'),
            row('caf\u00e9 (1).txt'),
        ]
        expect(pathsOf(rows)).toEqual([
            'caf\u00e9.txt',
            'caf\u00e9 (1).txt',
            'CAF\u00c9 (2).txt',
            'caf\u00e9 (1) (1).txt',
        ])
    })

    test('two folders of one name keep their own files, and a file can have the name of a folder', () => {
        const first = row('x', { isFolder: true, file: null })
        const second = row('x', { isFolder: true, file: null })
        const rows = [
            first,
            second,
            row('x'),
            row('f', { parent: first.id }),
            row('f', { parent: second.id }),
        ]
        expect(pathsOf(rows)).toEqual(['x/', 'x (1)/', 'x (2)', 'x/f', 'x (1)/f'])
    })

    test('keeps the name of the file of errors for itself', () => {
        expect(pathsOf([row('_download_errors.txt')])).toEqual(['_download_errors (1).txt'])
    })

    test('has no entry for a file with no content', () => {
        expect(pathsOf([row('new.txt', { file: null })])).toEqual([])
    })

    test('no path leaves the zip', () => {
        const up = row('..', { isFolder: true, file: null })
        const rows = [up, row('../x', { parent: up.id }), row('/y', { parent: up.id })]
        expect(pathsOf(rows)).toEqual(['_/', '_/.._x', '_/_y'])
    })
})
