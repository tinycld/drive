// The folder tree of a drop in a browser. Core's drop zone takes no folder, so drive reads the entries itself
import type { DroppedEntry } from './upload-tree'

const readSome = (reader: FileSystemDirectoryReader) =>
    new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))

// A reader gives a folder in parts, and an empty part at the end
async function childrenOf(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
    const all: FileSystemEntry[] = []
    for (let part = await readSome(reader); part.length > 0; part = await readSome(reader)) {
        all.push(...part)
    }
    return all
}

const fileOf = (entry: FileSystemFileEntry) =>
    new Promise<File>((resolve, reject) => entry.file(resolve, reject))

async function walk(entry: FileSystemEntry, path: string, found: DroppedEntry[]) {
    if (entry.isFile) {
        found.push({ path, file: await fileOf(entry as FileSystemFileEntry) })
        return
    }
    found.push({ path, file: null })
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    for (const child of await childrenOf(reader)) {
        await walk(child, `${path}/${child.name}`, found)
    }
}

export interface Dropped {
    /** The files of a drop with no folder. */
    files: File[]
    /** The entries of a drop with a folder, else null. */
    tree: DroppedEntry[] | null
}

/** Call it in the drop event itself: the browser empties the data after the event. */
export function readDrop(data: DataTransfer): Promise<Dropped> {
    const files = Array.from(data.files)
    const entries = Array.from(data.items).flatMap(item => item.webkitGetAsEntry?.() ?? [])
    if (!entries.some(entry => entry.isDirectory)) return Promise.resolve({ files, tree: null })
    return readTree(entries)
}

async function readTree(entries: FileSystemEntry[]): Promise<Dropped> {
    const tree: DroppedEntry[] = []
    for (const entry of entries) await walk(entry, entry.name, tree)
    return { files: [], tree }
}
