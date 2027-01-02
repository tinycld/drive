import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import type { ShareEditorEntry } from '@tinycld/core/client/file-viewer/types'
import { useShareSession } from '@tinycld/core/client/lib/share-session'
import { anonMount } from '@tinycld/core/shared/lib/editor/share-mount'
import { SHARE_API } from '../../lib/share-api'

interface SharedEditorProps {
    editor: ShareEditorEntry
    token: string
    mimeType: string
}

/** The editor of another package for the file of the link, with the access of the session of the link. */
export function SharedEditor({ editor, token, mimeType }: SharedEditorProps) {
    const { session } = useShareSession({ address: `${SHARE_API}/open`, token })
    if (session === null) return <LoadingState />
    const { component: Editor } = editor
    return <Editor mount={anonMount({ ...session, mimeType })} />
}
