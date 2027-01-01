import { useTouchTarget } from '@tinycld/core/client/lib/use-touch-target'
import { Pressable, Text, View } from 'react-native'
import type { Crumb } from '../../hooks/use-breadcrumb'
import type { DrivePage } from '../../hooks/use-drive-page'
import { openSection } from '../../lib/drive-hrefs'

/** The folders above the one of the page, in a wide window. A phone has "Go up". */
export function Breadcrumb({ page, isVisible }: { page: DrivePage; isVisible: boolean }) {
    if (!isVisible) return null
    // The last one is the heading of the page
    const above: Crumb[] = page.crumbs.slice(0, -1)
    const crumbs = above.map(crumb => (
        <CrumbButton key={crumb.id} name={crumb.name} onPress={() => page.open(crumb.id)} />
    ))
    return (
        <View className="flex-row flex-wrap items-center">
            <CrumbButton name="My Files" onPress={() => openSection('files')} />
            {crumbs}
        </View>
    )
}

function CrumbButton({ name, onPress }: { name: string; onPress: () => void }) {
    const touchTarget = useTouchTarget()
    return (
        <View className="min-w-0 flex-row items-center">
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Breadcrumb: ${name}`}
                className={`justify-center px-1 ${touchTarget}`}
                onPress={onPress}
            >
                <Text numberOfLines={1} className="text-sm text-muted-foreground">
                    {name}
                </Text>
            </Pressable>
            <Text aria-hidden className="text-sm text-muted-foreground">
                /
            </Text>
        </View>
    )
}
