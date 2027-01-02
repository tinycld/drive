import { Menu } from '@tinycld/core/client/ui/menu'
import { FileText, Shapes } from 'lucide-react-native'
import type { ActionItem } from '../../lib/action-item'
import { canExport, type ExportFormat } from '../../lib/export-item'

interface ExportRowsProps {
    item: ActionItem
    onExport: (item: ActionItem, to: ExportFormat) => void
}

export function ExportRows({ item, onExport }: ExportRowsProps) {
    return (
        <>
            <ExportRow item={item} to="pdf" onExport={onExport} />
            <ExportRow item={item} to="svg" onExport={onExport} />
        </>
    )
}

function ExportRow({ item, to, onExport }: ExportRowsProps & { to: ExportFormat }) {
    if (item.isFolder || !item.file || !canExport(item.mimeType ?? '', to)) return null
    return (
        <Menu.Item
            label={`Export to ${to.toUpperCase()}`}
            icon={to === 'pdf' ? FileText : Shapes}
            onSelect={() => onExport(item, to)}
        />
    )
}
