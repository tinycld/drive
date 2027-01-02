import { StarIcon } from '@tinycld/core/client/components/StarIcon'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { useTouchTarget } from '@tinycld/core/client/lib/use-touch-target'
import { Users } from 'lucide-react-native'
import { type GestureResponderEvent, Pressable, View } from 'react-native'

/**
 * For each control in a row or a card. On a device the menu of the row opens by a timer that watches each touch of the
 * row, and the release on a control is still its press: so a long press on a control must not reach the row.
 * The swipe row of core then does not see this touch for its reset, which does no harm: the list gives each row a key of
 * its item.
 */
export const OWN_TOUCH = {
    onTouchStart: (event: GestureResponderEvent) => event.stopPropagation(),
}

export function SharedMark({ isVisible }: { isVisible: boolean }) {
    const color = useThemeColor('muted-foreground')
    if (!isVisible) return null
    return (
        <View accessibilityRole="image" accessibilityLabel="Shared" className="shrink-0">
            <Users size={14} color={color} />
        </View>
    )
}

interface StarButtonProps {
    isVisible: boolean
    name: string
    isStarred: boolean
    onPress: () => void
}

export function StarButton({ isVisible, name, isStarred, onPress }: StarButtonProps) {
    const touchTarget = useTouchTarget()
    if (!isVisible) return null
    return (
        <Pressable
            {...OWN_TOUCH}
            accessibilityRole="button"
            accessibilityLabel={isStarred ? `Unstar ${name}` : `Star ${name}`}
            className={`items-center justify-center p-1 ${touchTarget}`}
            onPress={event => {
                // The row below the button opens a folder
                event.stopPropagation()
                onPress()
            }}
        >
            <StarIcon isStarred={isStarred} size={16} />
        </Pressable>
    )
}
