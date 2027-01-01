// The formats of the documents that the server can convert, and the reading of a stored file
import { files } from 'ferrobase:server'
// By the package name: a relative import of `shared/` from server code makes the file server code, which the app refuses
import { mimeOf } from '@tinycld/drive/shared/mime'

// A larger file has no text, no picture and no export, until G160 of Ferrobase: the bytes are in the memory of the call
export const CONVERT_BYTES_AT_MOST = 5 * 1024 * 1024

const OFFICE = 'application/vnd.openxmlformats-officedocument'

const DOCUMENT_FORMATS: Readonly<Record<string, string>> = {
    [`${OFFICE}.wordprocessingml.document`]: 'docx',
    [`${OFFICE}.spreadsheetml.sheet`]: 'xlsx',
    [`${OFFICE}.presentationml.presentation`]: 'pptx',
    'application/rtf': 'rtf',
    'text/rtf': 'rtf',
    'application/epub+zip': 'epub',
    'application/pdf': 'pdf',
    'text/html': 'html',
}

// Their bytes are their words, and `convert` can lay them out on pages
const TEXT_FORMATS: Readonly<Record<string, string>> = {
    'text/plain': 'txt',
    'text/markdown': 'md',
    'text/csv': 'csv',
}

const OTHER_TEXT = ['application/json', 'application/xml', 'application/yaml']

// The type of a text type can have parameters, such as `charset`
const plain = (type: string) => type.split(';', 1).join('').trim().toLowerCase()

/** The format of a document whose words come out of a conversion. */
export const documentFormat = (type: string) => DOCUMENT_FORMATS[plain(type)]

export const isText = (type: string) =>
    !documentFormat(type) && (plain(type).startsWith('text/') || OTHER_TEXT.includes(plain(type)))

/** The format of the input of an export. */
export const exportFormat = (name: string, type: string) => {
    const known = plain(mimeOf(name, type))
    return DOCUMENT_FORMATS[known] ?? TEXT_FORMATS[known]
}

/** The bytes of a stored file, or null when it is above the limit of a conversion. */
export async function readToConvert(id: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const { file, body } = await files.get(id)
    if (file.size > CONVERT_BYTES_AT_MOST) {
        await body.cancel()
        return null
    }
    return new Uint8Array(await new Response(body).arrayBuffer())
}

const codeOf = (error: unknown) => (error instanceof Error && 'code' in error ? error.code : null)

/** The converter cannot read this content, and never will. */
export const isUnreadable = (error: unknown) => {
    const code = codeOf(error)
    return code === 'convert_failed' || code === 'unsupported_format'
}

export const isBusy = (error: unknown) => codeOf(error) === 'server_busy'
