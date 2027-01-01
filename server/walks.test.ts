// A recursive query that walks down the tree does not use an index of `drive_items` by itself (G215): at 10,000 items it
// then takes 3.5 s. So each such query names the index, and the migration must have it
import { globSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test } from 'vitest'

const drive = resolve(import.meta.dirname, '..')
const read = (path: string) => readFileSync(join(drive, path), 'utf8')

// The tagged templates of the server code that have a recursive query
const queries = globSync('server/**/*.ts', { cwd: drive })
    .filter(path => !path.endsWith('.test.ts'))
    .flatMap(path => read(path).match(/`WITH RECURSIVE[^`]*`/g) ?? [])

const migrations = globSync('migrations/*.sql', { cwd: drive }).map(read).join('\n')

// A join of the tree with the items below it
const DOWN = /JOIN drive_items AS \w+[^\n]*\s+ON \w+\.(parent|attached_to) = \w+\.id/g

test('each walk down the tree names an index of the parent, which the migration has', () => {
    const joins = queries.flatMap(query => query.match(DOWN) ?? [])
    expect(joins.length).toBeGreaterThan(5)
    for (const found of joins) {
        const index = /INDEXED BY "(ix_drive_items:[\w,]+)"/.exec(found)?.[1]
        const column = /ON \w+\.(\w+) =/.exec(found)?.[1]
        expect(index, found).toBeDefined()
        expect(index?.split(':')[1]?.split(',')[0], found).toBe(column)
        expect(migrations).toContain(`CREATE INDEX "${index}"`)
    }
})
