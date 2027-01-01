import type { CompiledField } from '@ferrobase/client/schema'
import { expect, test } from 'vitest'
import schema from '../schema'
import { shape } from './shape'

const COLLECTIONS = [
    { address: 'drive/items', name: 'items' },
    { address: 'drive/shares', name: 'shares' },
    { address: 'drive/share_links', name: 'share_links' },
] as const

const TYPES: Record<string, string> = { bool: 'boolean', enum: 'select', int: 'number' }

test('the shape of the fields agrees with the schema', () => {
    for (const { address, name } of COLLECTIONS) {
        const fields: Record<string, CompiledField> = schema.compiled.collections[name].fields
        for (const [key, given] of Object.entries(shape[address]?.fields ?? {})) {
            const field = fields[key]
            const type = TYPES[String(field?.type)] ?? field?.type
            // The compiled schema names a collection of its own package with no package name
            const relation = field?.type === 'relation' ? field.target : null
            const full = relation === null || relation === 'users' ? relation : `drive/${relation}`
            const target = full === null ? {} : { target: full }
            const options = field?.type === 'enum' ? { options: field.values } : {}
            const rule = field?.read === undefined ? {} : { hasReadRule: true }
            expect(given, key).toEqual({ type, ...target, ...options, ...rule })
        }
    }
    // `users` is of the sign-in system
    expect(Object.keys(shape)).toEqual([...COLLECTIONS.map(({ address }) => address), 'users'])
})

// Who has the token has the link
test('no rule can have the token of a link', () => {
    const keys = Object.keys(shape['drive/share_links']?.fields ?? {})
    expect(keys).not.toContain('token')
})
