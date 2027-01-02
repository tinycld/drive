import { Menu } from '@tinycld/core/client/ui/menu'
import { Info } from 'lucide-react-native'
import { useDetailsStore } from '../../stores/details-store'

export function InfoRow({ itemId }: { itemId: string }) {
    const show = useDetailsStore(s => s.show)
    return <Menu.Item label="Info" icon={Info} onSelect={() => show(itemId)} />
}
