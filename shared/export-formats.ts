// The types that the server can convert, each with its format: for the export of the server and for the menu of the app

const OFFICE = 'application/vnd.openxmlformats-officedocument'

/** A document whose words come out of a conversion. */
export const DOCUMENT_FORMATS: Readonly<Record<string, string>> = {
    [`${OFFICE}.wordprocessingml.document`]: 'docx',
    [`${OFFICE}.spreadsheetml.sheet`]: 'xlsx',
    [`${OFFICE}.presentationml.presentation`]: 'pptx',
    'application/rtf': 'rtf',
    'text/rtf': 'rtf',
    'application/epub+zip': 'epub',
    'application/pdf': 'pdf',
    'text/html': 'html',
    'application/xhtml+xml': 'xhtml',
}

/** A type that `convert` can lay out on pages, and that needs no conversion for its words. */
export const TEXT_FORMATS: Readonly<Record<string, string>> = {
    'text/plain': 'txt',
    'text/markdown': 'md',
    'text/x-markdown': 'md',
    'text/csv': 'csv',
    'application/csv': 'csv',
    'text/tab-separated-values': 'tsv',
}
