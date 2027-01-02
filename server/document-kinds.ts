// The kinds of documents that drive can make, show and compare. A package that knows a type gives its kind
// (`@tinycld/drive/server/document-kinds`). It is a pure module: from `ferrobase:server` it imports nothing.
//
// A function of a kind runs in a call of drive, with the `ferrobase:server` of the package that gave it. There the
// imported `db` of that package does not work, so a function can use `files` and `kv`, and no collection.

/** One content of a document: ids of stored files. `state` is the editor state beside the file. */
export interface VersionSource {
    file: string
    state: string | null
}

/**
 * **The HTML of `render` and `compare`.** It is made of the content of a user, and drive does not clean it. The kind
 * cleans it (`diffHtml` of core is not a sanitizer). A client shows it only in `HtmlSurface` of core, which runs no
 * script of the fragment. The fragment has no `<html>` and no `<body>`.
 *
 * No function checks access: drive checks it before the call.
 */
export interface DocumentKind {
    /** The stored types of the files of this kind, such as `text/markdown`. */
    types: readonly string[]
    /** The bytes of a new, empty document. The server must find one of `types` for them. */
    blank?(name: string): Promise<Uint8Array<ArrayBuffer>>
    /** The words of the file, for the search. With it, drive converts the file for no words and no picture. */
    text?(source: VersionSource): Promise<string>
    /** The fragment of HTML that shows a version. */
    render?(source: VersionSource): Promise<string>
    /** `older` is null for the first version. */
    compare?(
        older: VersionSource | null,
        newer: VersionSource
    ): Promise<{ html: string } | { unsupported: string }>
}

const kinds = new Map<string, { pkg: string; kind: DocumentKind }>()

const plainType = (type: string) => type.split(';', 1).join('').trim().toLowerCase()

/** Call it at the top of the server entry of the package. Two kinds for one type stop the load. */
export function provideDocumentKind(pkg: string, kind: DocumentKind): void {
    if (kind.types.length === 0) throw new Error(`${pkg}: a document kind has no type`)
    for (const type of kind.types.map(plainType)) {
        const other = kinds.get(type)
        if (other) {
            throw new Error(`${pkg}: ${other.pkg} has the document kind of ${type} already`)
        }
        kinds.set(type, { pkg, kind })
    }
}

export const documentKindOf = (type: string | null | undefined): DocumentKind | undefined =>
    type ? kinds.get(plainType(type))?.kind : undefined
