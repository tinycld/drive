import { describe, expect, test } from 'vitest'
import { canExport } from './export-item'

describe('the formats of an export', () => {
    test('a document and a text go to PDF and to SVG', () => {
        for (const to of ['pdf', 'svg'] as const) {
            expect(canExport('text/plain; charset=utf-8', to)).toBe(true)
            expect(canExport('text/csv', to)).toBe(true)
        }
    })

    test('a PDF goes to SVG only, and an image to nothing', () => {
        expect(canExport('application/pdf', 'pdf')).toBe(false)
        expect(canExport('application/pdf', 'svg')).toBe(true)
        expect(canExport('image/png', 'pdf')).toBe(false)
        expect(canExport('', 'svg')).toBe(false)
    })
})
