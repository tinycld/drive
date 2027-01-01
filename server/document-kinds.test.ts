import { describe, expect, test } from 'vitest'
import { documentKindOf, provideDocumentKind } from './document-kinds'

describe('the kinds of documents', () => {
    test('a kind is found by each of its types, with or with no parameters', () => {
        const kind = { types: ['Text/X-One', 'text/x-two'] }
        provideDocumentKind('widgets', kind)
        expect(documentKindOf('text/x-one')).toBe(kind)
        expect(documentKindOf('text/x-two; charset=utf-8')).toBe(kind)
        expect(documentKindOf('text/x-three')).toBeUndefined()
        expect(documentKindOf(null)).toBeUndefined()
    })

    test('two kinds for one type stop the load', () => {
        provideDocumentKind('widgets', { types: ['text/x-same'] })
        expect(() => provideDocumentKind('sprockets', { types: ['text/x-same'] })).toThrow(
            'sprockets: widgets has the document kind of text/x-same already'
        )
    })

    test('a kind with no type stops the load', () => {
        expect(() => provideDocumentKind('sprockets', { types: [] })).toThrow('no type')
    })
})
