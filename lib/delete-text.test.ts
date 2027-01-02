import { describe, expect, test } from 'vitest'
import { deleteText } from './delete-text'

const folder = { name: 'Box', isFolder: true }

describe('the question of a delete for good', () => {
    test('a folder says how many items go with it, up to a bound', () => {
        expect(deleteText(folder, 1, 1000)).toContain('“Box” and the 1 item in it')
        expect(deleteText(folder, 3, 1000)).toContain('and the 3 items in it')
        expect(deleteText(folder, 1001, 1000)).toContain('and more than 1,000 items in it')
    })

    test('a folder that is not counted yet says all', () => {
        expect(deleteText(folder, null, 1000)).toContain('“Box” and all in it')
    })

    test('a file and an empty folder name only themselves', () => {
        const text = '“a.txt” will be deleted permanently. You cannot undo this.'
        expect(deleteText({ name: 'a.txt', isFolder: false }, null, 1000)).toBe(text)
        expect(deleteText(folder, 0, 1000)).toContain('“Box” will be deleted')
    })

    test('a folder says that its files in the trash go too, also when it counts none', () => {
        const more = 'Files from this folder that are in the trash on their own are deleted too.'
        for (const count of [null, 0, 3]) {
            expect(deleteText(folder, count, 1000)).toContain(more)
        }
    })
})
