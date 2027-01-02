import { usePreviews } from '@tinycld/core/client/file-viewer/use-previews'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { withAlpha } from '../lib/color-alpha'

/** The styles of the HTML of a version: those of the viewer of the type, and the marks of a compare. */
export function useVersionCss(mimeType: string) {
    const added = useThemeColor('success')
    const removed = useThemeColor('danger')
    const format = useThemeColor('warning')
    const typeCss = usePreviews()?.previewFor(mimeType).htmlCss ?? ''
    return `${typeCss}
ins, [data-diff="ins"] { background: ${withAlpha(added, 0.22)}; text-decoration: none; }
del, [data-diff="del"] { background: ${withAlpha(removed, 0.18)}; text-decoration: line-through; }
[data-changed="format"] { border-left: 3px solid ${format}; padding-left: 6px; }
`
}
