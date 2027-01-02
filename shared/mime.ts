// A browser or a WebDAV client can give no type for a file. The server makes previews, the search text and the choice
// of the editor from the type, so a document with no type would lose all three
const BY_EXTENSION: Readonly<Record<string, string>> = {
    rtf: 'application/rtf',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    epub: 'application/epub+zip',
    csv: 'text/csv',
    md: 'text/markdown',
    markdown: 'text/markdown',
    txt: 'text/plain',
    pdf: 'application/pdf',
    htm: 'text/html',
    html: 'text/html',
    json: 'application/json',
    xml: 'application/xml',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    avif: 'image/avif',
    svg: 'image/svg+xml',
}

const UNKNOWN = 'application/octet-stream'

/** The type of a file: the given one, or the one of its extension when none is given. */
export function mimeOf(name: string, type: string): string {
    if (type && type !== UNKNOWN) return type
    const dot = name.lastIndexOf('.')
    const extension = dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
    return BY_EXTENSION[extension] ?? type
}
