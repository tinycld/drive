import type { DriveDocumentKinds } from '@tinycld/drive/client/document-kinds'
import { FileText } from 'lucide-react-native'

const kinds: DriveDocumentKinds = [
    {
        id: 'drivestub.stub',
        type: 'application/x-drivestub',
        label: 'stub',
        defaultName: 'Untitled.stub',
        icon: FileText,
        templateExtension: '.tmpl.stub',
    },
]
export default kinds
