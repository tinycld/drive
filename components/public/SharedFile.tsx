// The page of the link of one file: the page of core, with the editor of a package in place of the viewer when a package
// gives one for the type (slot `core.previews`)

import { PublicShareLayout } from '@tinycld/core/client/components/public-share/PublicShareLayout'
import {
    type PublicShareMetadata,
    publicShareMetadataSchema,
} from '@tinycld/core/client/components/public-share/types'
import type { Previews } from '@tinycld/core/client/file-viewer/types'
import { usePreviews } from '@tinycld/core/client/file-viewer/use-previews'
import { useRef, useState } from 'react'
import { View } from 'react-native'
import { useBusyPreview } from '../../hooks/use-busy-preview'
import type { LinkVisitor } from '../../hooks/use-link-visitor'
import {
    documentSchema,
    fileUrlSchema,
    readShared,
    type SharedDocument,
    type ShareRequest,
} from '../../lib/share-api'
import { forUser } from '../../lib/share-texts'
import { BusyPreview } from './BusyPreview'
import { SharedEditor } from './SharedEditor'
import { ShareLoading } from './ShareMessage'
import { SignInBar } from './SignInBar'

interface SharedFileProps {
    token: string
    request: ShareRequest
    /** The answer that said that the link is of a file. The page does not ask for it a second time. */
    first: SharedDocument
    link: LinkVisitor
}

export function SharedFile(props: SharedFileProps) {
    const previews = usePreviews()
    if (previews === null) return <ShareLoading />
    return <FilePage previews={previews} {...props} />
}

function FilePage(props: SharedFileProps & { previews: Previews }) {
    const { previews, token, request, first, link } = props
    // Kept for this mount: another editor would throw away what the visitor types
    const [editor] = useState(() => previews.shareEditorFor(first.mimeType))
    const kept = useRef<SharedDocument | null>(first)

    const fetchMetadata = async (): Promise<PublicShareMetadata> => {
        const held = kept.current
        kept.current = null
        const read = held ?? (await readShared(request, 'document', documentSchema))
        return publicShareMetadataSchema.parse(read)
    }
    const fetchDownloadUrl = async () =>
        (await forUser(readShared(request, 'download', fileUrlSchema, {}))).fileUrl
    const renderEditor =
        editor &&
        ((metadata: PublicShareMetadata) => (
            <SharedEditor editor={editor} token={token} mimeType={metadata.mimeType} link={link} />
        ))
    const busy = useBusyPreview(token, request, first)
    const renderBusy = busy.isBusy ? () => <BusyPreview onRetry={busy.retry} /> : undefined

    return (
        <View className="flex-1 bg-background">
            <PublicShareLayout
                queryKey={['drive.share', token]}
                fetchMetadata={fetchMetadata}
                fetchDownloadUrl={fetchDownloadUrl}
                renderPreview={renderEditor ?? renderBusy}
            />
            <SignInBar
                token={token}
                link={link}
                hasEditor={Boolean(editor)}
                hasNoCode={Boolean(first.hasNoCode)}
            />
        </View>
    )
}
