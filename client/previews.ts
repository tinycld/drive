// What drive adds to each preview of the app, through the slot `core.previews`

import type { PreviewContribution } from '@tinycld/core/client/file-viewer/types'
import { useExportPdf, useExportSvg } from '../hooks/use-export-actions'

const contribution: PreviewContribution = {
    actions: { 'drive.export-pdf': useExportPdf, 'drive.export-svg': useExportSvg },
}
export default contribution
