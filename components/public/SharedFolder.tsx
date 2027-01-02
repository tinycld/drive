// The page of the link of a folder: the path, the list, and the preview of one file. The folder and the file of the
// preview are in the address, so the back of the browser and a reload work

import { DocumentTitle } from '@tinycld/core/client/components/DocumentTitle'
import { PublicShareError } from '@tinycld/core/client/components/public-share/types'
import { useParams } from 'one'
import { View } from 'react-native'
import { useSharedDownloads } from '../../hooks/use-shared-downloads'
import { type SharedList, useSharedFolder } from '../../hooks/use-shared-folder'
import type { SharedDocument, ShareRequest } from '../../lib/share-api'
import { SharedFolderHeader } from './SharedFolderHeader'
import { SharedPreview } from './SharedPreview'
import { SharedRows } from './SharedRows'
import { FolderGone } from './SharedStates'
import { ShareLoading, ShareRefusal } from './ShareMessage'

interface SharedFolderProps {
    token: string
    request: ShareRequest
    document: SharedDocument
}

export function SharedFolder({ token, request, document }: SharedFolderProps) {
    const { folder: asked = '', file = '' } = useParams<{ folder?: string; file?: string }>()
    const list = useSharedFolder(token, request, asked)
    const downloads = useSharedDownloads(request, list.reload)
    const refusal = refusalOf(list)
    // A folder that went away is not the end of the link: the folder of the link then says which it is
    if (refusal?.status === 404 && asked) return <FolderGone token={token} />
    if (refusal || (list.error && !list.folder)) {
        return <ShareRefusal error={list.error} onRetry={list.reload} />
    }
    if (!list.folder) return <ShareLoading />
    return (
        <View className="flex-1 bg-background">
            <DocumentTitle title={list.folder.name} includeOrg={false} />
            <SharedFolderHeader
                token={token}
                list={list}
                folder={list.folder}
                orgName={document.orgName}
                downloads={downloads}
            />
            <SharedRows token={token} asked={asked} list={list} downloads={downloads} />
            <SharedPreview
                token={token}
                asked={asked}
                file={file}
                list={list}
                downloads={downloads}
            />
        </View>
    )
}

const refusalOf = ({ error }: SharedList) => (error instanceof PublicShareError ? error : null)
