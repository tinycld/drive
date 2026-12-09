/// <reference path="../../tinycld/server/pb_data/types.d.ts" />
//
// Set mime_type from the file name for office and RTF files stored with an
// unknown type.
//
// WebDAV and the drive CLI guess the type with Go's mime.TypeByExtension.
// Before Go 1.26 its built-in table had no .docx, .xlsx, .pptx or .rtf, and
// the runtime image ships no /etc/mime.types, so those uploads were stored as
// application/octet-stream. Text, calc and the previewers gate on the stored
// type, so such a file could not be opened. Current builds guess these types
// correctly; this migration repairs the rows that older builds wrote.
//
// A raw UPDATE, not app.save: the new value is derived from the row's own
// name, which a validated save already accepted, and a save would run the
// item hooks (versions, size, index) for a change to metadata only.
//
// The down migration does nothing: the old value was "unknown", and the
// changed rows cannot be told from rows that had the right type before.

const MIME_BY_EXTENSION = [
    ['%.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ['%.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    ['%.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
    ['%.rtf', 'application/rtf'],
]

migrate(
    app => {
        for (const [pattern, mime] of MIME_BY_EXTENSION) {
            app.db()
                .newQuery(
                    `UPDATE drive_items SET mime_type = {:mime}
                     WHERE is_folder = FALSE
                       AND (mime_type = 'application/octet-stream' OR mime_type = '')
                       AND lower(name) LIKE {:pattern}`
                )
                .bind({ mime, pattern })
                .execute()
        }
    },
    () => {}
)
