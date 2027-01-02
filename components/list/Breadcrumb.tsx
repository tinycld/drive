import { useTouchTarget } from '@tinycld/core/client/lib/use-touch-target'
import { Pressable, Text, View } from 'react-native'
import type { Crumb } from '../../hooks/use-breadcrumb'
import type { DrivePage } from '../../hooks/use-drive-page'
import { openSection, SECTION_TITLES } from '../../lib/drive-hrefs'
import { DropView } from '../dnd/DropView'

const idsOf = (crumbs: readonly Crumb[]) => crumbs.map(crumb => crumb.id)

/** The folders above the one of the page, in a wide window. A phone has "Go up". */
export function Breadcrumb({ page, isVisible }: { page: DrivePage; isVisible: boolean }) {
    if (!isVisible) return null
    // The last one is the heading of the page
    const above: Crumb[] = page.crumbs.slice(0, -1)
    const crumbs = above.map((crumb, at) => (
        <DropView
            key={crumb.id}
            name={crumb.name}
            folder={{ folder: crumb.id, above: idsOf(above.slice(0, at)) }}
        >
            <CrumbButton name={crumb.name} onPress={() => page.open(crumb.id)} />
        </DropView>
    ))
    return (
        <View className="flex-row flex-wrap items-center">
            <RootCrumb home={page.home} />
            {crumbs}
        </View>
    )
}

/** Only My Files takes a drop: nothing moves to "Shared with me". */
function RootCrumb({ home }: { home: DrivePage['home'] }) {
    const button = <CrumbButton name={SECTION_TITLES[home]} onPress={() => openSection(home)} />
    if (home === 'shared') return button
    return (
        <DropView folder={{ folder: null, above: [] }} name={SECTION_TITLES[home]}>
            {button}
        </DropView>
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
