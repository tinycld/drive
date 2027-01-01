import { describe, expect, test } from 'vitest'
import { FILES, FOLDERS, mimeForName, SHARED_FOLDER, sharedNames, TRASHED } from './seed-data'

const folderKeys = [...FOLDERS.map(folder => folder.key), SHARED_FOLDER.key]

describe('the seed data of drive', () => {
    test('each file is in a folder that is there, and no folder has one name two times', () => {
        const places = new Set<string>()
        for (const { folder, name } of FILES) {
            if (folder !== null) expect(folderKeys).toContain(folder)
            expect(places.has(`${folder}/${name}`), name).toBe(false)
            places.add(`${folder}/${name}`)
        }
    })

    test('a folder comes after its parent', () => {
        const before = new Set<string>()
        for (const { key, parent } of FOLDERS) {
            if (parent !== null) expect(before).toContain(parent)
            before.add(key)
        }
    })

    test('the shared folder has two files, and one file is in the trash', () => {
        expect(FILES.filter(file => file.folder === SHARED_FOLDER.key)).toHaveLength(2)
        expect(FILES.map(file => file.name)).toContain(TRASHED.name)
        expect(sharedNames()).not.toContain(TRASHED.name)
    })

    test('the shared names are the shared files, and the shared folder with its files', () => {
        const names = sharedNames()
        expect(names).toContain(SHARED_FOLDER.name)
        for (const file of FILES) {
            const isShared = file.shared || file.folder === SHARED_FOLDER.key
            expect(names.includes(file.name), file.name).toBe(isShared)
        }
    })

    test('a file with no bytes gets a type from its name', () => {
        expect(mimeForName('Recipes.md')).toBe('text/plain')
        expect(mimeForName('Demo Recording.mp4')).toBe('video/mp4')
        expect(mimeForName('Source Code Snapshot.tar.gz')).toBe('application/gzip')
        expect(mimeForName('unknown')).toBe('application/octet-stream')
    })
})
