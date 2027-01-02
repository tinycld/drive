import { useCopyItem } from '../../client/copy-item'
import { TemplatePickerDialog } from '../../client/TemplatePickerDialog'
import { useOpenMade } from '../../hooks/use-open-made'
import type { PeerKind } from '../../lib/peer-actions'
import { fromTemplateName } from '../../shared/template-naming'

interface Props {
    documentKind: PeerKind
    parent: string | null
    onClose: () => void
}

export function NewFromTemplateDialog({ documentKind, parent, onClose }: Props) {
    const { templateExtension, label } = documentKind
    const copy = useCopyItem()
    const openMade = useOpenMade()
    if (!templateExtension) return null
    // The dialog closes after the answer, so that it still holds the mutation then
    const pick = (template: { id: string; name: string }) => {
        const name = fromTemplateName(template.name, templateExtension)
        copy.mutate(
            { item: template.id, name, parent },
            {
                onSuccess: made => {
                    onClose()
                    openMade(made, parent)
                },
            }
        )
    }
    return (
        <TemplatePickerDialog
            isOpen
            extension={templateExtension}
            type={documentKind.type}
            title={`New ${label} from template`}
            onPick={pick}
            onClose={onClose}
            isPending={copy.isPending}
        />
    )
}
