// The paths of a zip from the rows of a tree. A name comes from a user, and the program that opens the zip writes files
// with it: so no name leaves its folder, and no two paths are one file

export const ERRORS_FILE = '_download_errors.txt'

export interface ZipRow {
    id: string
    name: string
    parent: string
    isFolder: boolean
    file: string | null
    updated: number | null
}

export interface ZipEntry {
    /** The path of a folder ends with `/`. */
    path: string
    /** Null for a folder. */
    file: string | null
    updated: number | null
}

// Most file systems take a name of at most 255 bytes, and a program that opens a zip adds its own ending
const NAME_BYTES = 200
// A longer end after the last dot is no extension
const EXTENSION_BYTES = 20

const bytesOf = (text: string) => new Blob([text]).size

// A leading dot is no extension
function split(name: string) {
    const dot = name.lastIndexOf('.')
    const ext = dot <= 0 ? '' : name.slice(dot)
    const base = bytesOf(ext) > EXTENSION_BYTES ? name : name.slice(0, name.length - ext.length)
    return { base, ext: name.slice(base.length) }
}

function cut(name: string) {
    if (bytesOf(name) <= NAME_BYTES) return name
    const { base, ext } = split(name)
    let short = ''
    let room = NAME_BYTES - bytesOf(ext)
    // By code points, so that no half of a character stays
    for (const character of base) {
        room -= bytesOf(character)
        if (room < 0) break
        short += character
    }
    return `${short}${ext}`
}

// Control characters, half characters, separators, the characters that Windows refuses in a name, and the characters
// that turn the text or that nobody sees, which can show another extension than the file has. U+200C and U+200D stay:
// Persian, Indic scripts and joined emoji need them
const UNSAFE =
    /[\p{Cc}\p{Cs}/\\:<>?*|"\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu
// Windows opens a device for such a name, also with an extension
const DEVICE = /^(con|conin\$|conout\$|prn|aux|nul|(com|lpt)[0-9\u00b9\u00b2\u00b3]) *(\.|$)/i

/** One part of a path: no separator, no drive letter, no device name, no control character, and never `.` or `..`. */
export function safeSegment(name: string) {
    const clean = name.normalize('NFC').replace(UNSAFE, '_')
    const named = DEVICE.test(clean) ? `_${clean}` : clean
    // Windows drops the dots and the spaces at the end, and `.. ` is then `..`
    return cut(named).replace(/[ .]+$/, '') || '_'
}

/** The names of one folder of the zip. */
function folderNames(reserved: string[]) {
    // A file system that does not tell upper case from lower case writes both to one file
    const keyOf = (name: string) => name.toLowerCase()
    const taken = new Set(reserved.map(keyOf))
    // The next number of each name, so that many equal names stay fast
    const numbers = new Map<string, number>()
    return (name: string) => {
        const safe = safeSegment(name)
        const { base, ext } = split(safe)
        const key = keyOf(safe)
        let number = numbers.get(key) ?? 1
        let free = safe
        while (taken.has(keyOf(free))) {
            free = `${base} (${number})${ext}`
            number += 1
        }
        numbers.set(key, number)
        taken.add(keyOf(free))
        return free
    }
}

/**
 * The entries of the rows of a tree, in their order. A folder comes before its items, and `rootId` is the `parent` of
 * the items at the top. A file with no content has no entry. A row whose folder did not come before it has none also,
 * and goes to `onOrphan`.
 */
export function planZip(
    rootId: string,
    rows: readonly ZipRow[],
    onOrphan?: (row: ZipRow) => void
): ZipEntry[] {
    const folders = new Map([[rootId, { path: '', name: folderNames([ERRORS_FILE]) }]])
    const entries: ZipEntry[] = []
    for (const row of rows) {
        const folder = folders.get(row.parent)
        if (!folder) {
            onOrphan?.(row)
            continue
        }
        if (!(row.isFolder || row.file)) continue
        const path = `${folder.path}${folder.name(row.name)}`
        if (row.isFolder) folders.set(row.id, { path: `${path}/`, name: folderNames([]) })
        entries.push({
            path: row.isFolder ? `${path}/` : path,
            file: row.isFolder ? null : row.file,
            updated: row.updated,
        })
    }
    return entries
}
