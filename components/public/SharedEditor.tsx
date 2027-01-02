import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import type { ShareEditorEntry } from '@tinycld/core/client/file-viewer/types'
import { useShareSession } from '@tinycld/core/client/lib/share-session'
import { anonMount, guestMount } from '@tinycld/core/shared/lib/editor/share-mount'
import { accountOf, type LinkVisitor } from '../../hooks/use-link-visitor'
import { SHARE_API } from '../../lib/share-api'
import { SHARE_ROLES } from '../../shared/roles'

interface SharedEditorProps {
    editor: ShareEditorEntry
    token: string
    mimeType: string
    link: LinkVisitor
}

/**
 * The editor of another package for the file of the link. A guest with a share of the file has the role of that share,
 * and each other visitor only reads.
 */
export function SharedEditor({ editor, token, mimeType, link }: SharedEditorProps) {
    const { session } = useShareSession({ address: `${SHARE_API}/open`, token })
    if (session === null) return <LoadingState />
    const shared = { ...session, mimeType }
    const account = accountOf(link)
    const { visitor } = link
    const role = SHARE_ROLES.find(one => visitor.kind === 'guest' && visitor.role === one)
    const mount =
        account && role
            ? guestMount(shared, { id: account.id, name: account.name, role })
            : anonMount(shared)
    const { component: Editor } = editor
    return <Editor mount={mount} />
}
