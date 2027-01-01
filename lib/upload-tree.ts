/** One entry of a dropped folder tree. A folder has no file. */
export interface DroppedEntry {
    path: string
    file: File | null
}

interface Place {
    path: string
    name: string
    /** Null at the top of the drop. */
    parentPath: string | null
}

const placeOf = (path: string): Place => {
    const at = path.lastIndexOf('/')
    return { path, name: path.slice(at + 1), parentPath: at < 0 ? null : path.slice(0, at) }
}

const depthOf = (path: string) => path.split('/').length

/** The folders, each one after its parent, and the files. */
export function planTree(entries: readonly DroppedEntry[]) {
    const folders = entries
        .filter(entry => entry.file === null)
        .map(entry => placeOf(entry.path))
        .sort((a, b) => depthOf(a.path) - depthOf(b.path) || a.path.localeCompare(b.path))
    const files = entries.flatMap(({ path, file }) => (file ? [{ ...placeOf(path), file }] : []))
    // A folder with a file is made by the upload of that file
    const emptyFolders = folders.filter(
        folder => !files.some(file => file.path.startsWith(`${folder.path}/`))
    )
    return { folders, files, emptyFolders }
}
