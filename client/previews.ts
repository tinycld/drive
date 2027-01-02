// What drive adds to each preview of the app, through the slot `core.previews`

import type { PreviewContribution } from '@tinycld/core/client/file-viewer/types'
import { useExportPdf, useExportSvg } from '../hooks/use-export-actions'
import { useSaveToDriveAction } from '../hooks/use-save-to-drive-action'

const contribution: PreviewContribution = {
    actions: {
        'drive.save': useSaveToDriveAction,
        'drive.export-pdf': useExportPdf,
        'drive.export-svg': useExportSvg,
    },
}
export default contribution
