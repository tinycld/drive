import { StarIcon } from '@tinycld/core/client/components/StarIcon'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { useTouchTarget } from '@tinycld/core/client/lib/use-touch-target'
import { Users } from 'lucide-react-native'
import { Pressable, View } from 'react-native'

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
