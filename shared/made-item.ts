// What `drive.newDocument` and `drive.copyItem` answer, for drive and its peers (`@tinycld/drive/shared/made-item`)

/** Enough to open the file at once. */
export interface MadeItem {
    item: string
    /** The server can give another name than the one asked for: a free one */
    name: string
    mimeType: string
    size: number
    /** The id of the stored file */
    file: string
}
