import { Menu } from '@tinycld/core/client/ui/menu'
import { Eye } from 'lucide-react-native'
import type { DriveItem } from '../../hooks/use-items'
import { usePeerActions } from '../../hooks/use-peer-actions'
import { useDriveUIStore } from '../../stores/drive-ui-store'

/** The rows of a file: the preview, and what other packages can do with it. */
export function FileRows({ item }: { item: DriveItem }) {
    const openPreview = useDriveUIStore(s => s.openPreview)
    const peers = usePeerActions(item)
    if (item.isFolder || !item.file) return null
    const rows = peers.map(({ id, icon, label, run }) => (
        <Menu.Item key={id} icon={icon} label={label} onSelect={run} />
    ))
    return (
        <>
            <Menu.Item label="Preview" icon={Eye} onSelect={() => openPreview(item.id)} />
            {rows}
        </>
    )
}
