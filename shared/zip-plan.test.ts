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
        ['a<b>c?d*e|f"g:h', 'a_b_c_d_e_f_g_h'],
        // Windows reads these names as devices, also with an extension
        ['CON', '_CON'],
        ['aux.txt', '_aux.txt'],
        ['Nul .tar.gz', '_Nul .tar.gz'],
        ['com1', '_com1'],
        ['LPT\u00b9.log', '_LPT\u00b9.log'],
        ['prn.', '_prn'],
        ['console.txt', 'console.txt'],
        ['com', 'com'],
        // Characters that turn the text, or that nobody sees
        ['a\u202etxt.exe', 'a_txt.exe'],
        ['\u202a\u202b\u202c\u202d', '____'],
        ['\u2066\u2067\u2068\u2069', '____'],
        ['a\u200bb\u200ec\u200fd', 'a_b_c_d'],
        ['a\u061cb\u2060c\ufeffd', 'a_b_c_d'],
        ['CONIN$', '_CONIN$'],
        ['conout$.txt', '_conout$.txt'],
        // A joined emoji and a Persian word need U+200D and U+200C
        ['\u{1f469}\u200d\u{1f4bb}.png', '\u{1f469}\u200d\u{1f4bb}.png'],
        [
            '\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645.txt',
            '\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645.txt',
        ],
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

    // A read that gave a row before its folder, or a folder that is not in the rows, must not lose the row in silence
    test('tells of each row whose folder is not in the plan', () => {
        const file = row('a.txt')
        const rows = [file, row('below a file', { parent: file.id }), row('b', { parent: 'gone' })]
        const lost: string[] = []
        const entries = planZip('root', rows, orphan => lost.push(orphan.id))
        expect(entries.map(entry => entry.path)).toEqual(['a.txt'])
        expect(lost).toEqual([rows[1]?.id, rows[2]?.id])
    })

    test('no path leaves the zip', () => {
        const up = row('..', { isFolder: true, file: null })
        const rows = [up, row('../x', { parent: up.id }), row('/y', { parent: up.id })]
        expect(pathsOf(rows)).toEqual(['_/', '_/.._x', '_/_y'])
    })
})
