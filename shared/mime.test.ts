import { expect, test } from 'vitest'
import { mimeOf } from './mime'

test('a file with no type gets it from the name', () => {
    expect(mimeOf('A.DOCX', '')).toBe(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    )
    expect(mimeOf('a.md', 'application/octet-stream')).toBe('text/markdown')
})

// A file client over WebDAV gives the server no type of the file
test('the types that the previews need come from the name', () => {
    expect(mimeOf('a.txt', '')).toBe('text/plain')
    expect(mimeOf('a.pdf', '')).toBe('application/pdf')
    expect(mimeOf('a.JPG', '')).toBe('image/jpeg')
    expect(mimeOf('a.png', 'application/octet-stream')).toBe('image/png')
})

test('a known type stays, and an unknown name has no new type', () => {
    expect(mimeOf('a.csv', 'text/plain')).toBe('text/plain')
    expect(mimeOf('a.xyz', '')).toBe('')
    expect(mimeOf('a.xyz', 'application/octet-stream')).toBe('application/octet-stream')
    expect(mimeOf('rtf', '')).toBe('')
})
