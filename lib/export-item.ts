import { downloadFromUrl } from '@tinycld/core/client/file-viewer/download'
import type { Db } from '@tinycld/core/client/lib/data'
import { refusalOf } from '@tinycld/core/client/lib/server-fetch'
import { UserError } from '@tinycld/core/client/lib/user-error'
import { DOCUMENT_FORMATS, TEXT_FORMATS } from '@tinycld/drive/shared/export-formats'
import { Platform } from 'react-native'
import type { ActionItem } from './action-item'

export type ExportFormat = 'pdf' | 'svg'

const MIME: Record<ExportFormat, string> = { pdf: 'application/pdf', svg: 'image/svg+xml' }

/** Whether a file of this type can be exported to `to`. A PDF is a source for SVG only. */
export function canExport(mimeType: string, to: ExportFormat) {
    const mime = mimeType.split(';')[0].trim().toLowerCase()
    if (mime === 'application/pdf') return to === 'svg'
    return mime in DOCUMENT_FORMATS || mime in TEXT_FORMATS
}

const baseName = (name: string) => {
    const dot = name.lastIndexOf('.')
    return dot > 0 ? name.slice(0, dot) : name
}

async function exportAddress(db: Db, item: string, to: ExportFormat) {
    const response = await db.fetch('/api/drive/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item, to }),
    })
    if (!response.ok) {
        const refusal = await refusalOf(response, 'The file could not be exported.')
        throw new UserError(refusal.message)
    }
    const { url } = (await response.json()) as { url: string }
    return Platform.OS === 'web' ? url : `${db.url}${url}`
}

/** A PDF, or an SVG of the first page, of a document. Core shows a failure. */
export function exportItem(db: Db, item: Pick<ActionItem, 'id' | 'name'>, to: ExportFormat) {
    const name = `${baseName(item.name)}.${to}`
    return downloadFromUrl(() => exportAddress(db, item.id, to), name, MIME[to])
}
