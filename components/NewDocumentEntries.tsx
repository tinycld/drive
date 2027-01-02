import { Menu } from '@tinycld/core/client/ui/menu'
import { LayoutTemplate } from 'lucide-react-native'
import { useTemplates } from '../client/use-templates'
import { allowedKinds, type PeerKind, usePeerActionsStore } from '../lib/peer-actions'
import { useItemDialogStore } from '../stores/item-dialog-store'

/** The entries of the menu "New" for the documents of other packages. */
export function NewDocumentEntries({
    parent,
    onNew,
}: {
    parent: string | null
    onNew: (kind: PeerKind) => void
}) {
    const kinds = usePeerActionsStore(s => s.kinds)
    const levels = usePeerActionsStore(s => s.levels)
    return allowedKinds({ kinds, levels }).map(kind => (
        <KindEntries key={kind.id} kind={kind} parent={parent} onNew={onNew} />
    ))
}

function KindEntries({
    kind,
    parent,
    onNew,
}: {
    kind: PeerKind
    parent: string | null
    onNew: (kind: PeerKind) => void
}) {
    return (
        <>
            <Menu.Item label={`New ${kind.label}`} icon={kind.icon} onSelect={() => onNew(kind)} />
            <TemplateEntry kind={kind} parent={parent} />
        </>
    )
}

// With no template of the kind, there is no entry
function TemplateEntry({ kind, parent }: { kind: PeerKind; parent: string | null }) {
    const openDialog = useItemDialogStore(s => s.open)
    const { templateExtension: extension, type } = kind
    const { templates } = useTemplates(extension && { extension, type })
    if (templates.length === 0) return null
    return (
        <Menu.Item
            label={`New ${kind.label} from template`}
            icon={LayoutTemplate}
            onSelect={() => openDialog({ kind: 'template', documentKind: kind, parent })}
        />
    )
}
