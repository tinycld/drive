/// <reference path="../../../server/pb_data/types.d.ts" />

// Raise the largest file Drive accepts from 100 MB to 10 GiB.
//
// The storage quota (core's per-user and per-org ceilings) is what bounds how
// much a user stores. This cap only bounds one file. PocketBase sets each
// request's body limit from the file fields' maxSize, so a file above this cap
// is cut off while it uploads.
//
// The client checks the same value before it sends a file: keep
// MAX_UPLOAD_BYTES in hooks/useFileUpload.ts the same as this one.
const MAX_FILE_BYTES = 10 * 1024 * 1024 * 1024
const OLD_MAX_FILE_BYTES = 100 * 1024 * 1024

const FILE_FIELDS = [
    ['drive_items', 'file'],
    ['drive_item_versions', 'file'],
]

function setMaxSize(app, maxSize) {
    for (const [collection, fieldName] of FILE_FIELDS) {
        const col = app.findCollectionByNameOrId(collection)
        const field = col.fields.getByName(fieldName)
        if (!field) throw new Error(`${fieldName} field not found on ${collection}`)
        field.maxSize = maxSize
        app.save(col)
    }
}

migrate(
    app => setMaxSize(app, MAX_FILE_BYTES),
    app => setMaxSize(app, OLD_MAX_FILE_BYTES)
)
