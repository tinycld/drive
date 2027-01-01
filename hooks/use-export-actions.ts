import type { FilePreviewSource, PreviewAction } from '@tinycld/core/client/file-viewer/types'
import { useDb } from '@tinycld/core/client/lib/data-context'
import { FileText, Shapes } from 'lucide-react-native'
import { canExport, type ExportFormat, exportItem } from '../lib/export-item'

const ICONS = { pdf: FileText, svg: Shapes }

/** The export of a file of drive, as a button of its preview. A file of another package has none. */
function useExportAction(to: ExportFormat): PreviewAction {
    const db = useDb()
    return {
        id: `drive.export-${to}`,
        icon: ICONS[to],
        label: `Export to ${to.toUpperCase()}`,
        isApplicable: (source: FilePreviewSource) =>
            db !== null &&
            source.record?.collection === 'drive/items' &&
            canExport(source.mimeType, to),
        onPress: ({ record, displayName }) => {
            if (db && record) void exportItem(db, { id: record.id, name: displayName }, to)
        },
    }
}

export const useExportPdf = () => useExportAction('pdf')
export const useExportSvg = () => useExportAction('svg')
