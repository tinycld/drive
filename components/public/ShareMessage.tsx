// What the page of a link shows in place of its content: as the page of one file of core does

import { DocumentTitle } from '@tinycld/core/client/components/DocumentTitle'
import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { PublicShareError } from '@tinycld/core/client/components/public-share/types'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { CloudOff, Link2Off } from 'lucide-react-native'
import { Text, View } from 'react-native'
import { refusalTexts } from '../../lib/share-texts'

export function ShareLoading() {
    return (
        <View className="flex-1 bg-background">
            <DocumentTitle title="Shared file" includeOrg={false} />
            <LoadingState message="Loading the shared file…" />
        </View>
    )
}

export function ShareRefusal({ error, onRetry }: { error: unknown; onRetry: () => void }) {
    const { title, text } = refusalTexts(error)
    // A link that the server refused stays refused, so there is nothing to try again
    const isRefused = error instanceof PublicShareError
    const Icon = isRefused ? Link2Off : CloudOff
    const color = useThemeColor('muted-foreground')
    return (
        <View className="flex-1 items-center justify-center gap-4 bg-background p-6">
            <DocumentTitle title={title} includeOrg={false} />
            <Icon size={64} color={color} />
            <Text
                role="heading"
                aria-level={1}
                className="text-center text-xl font-semibold text-foreground"
            >
                {title}
            </Text>
            <Text role="alert" className="max-w-sm text-center text-muted-foreground">
                {text}
            </Text>
            <RetryButton isVisible={!isRefused} onPress={onRetry} />
        </View>
    )
}

function RetryButton({ isVisible, onPress }: { isVisible: boolean; onPress: () => void }) {
    if (!isVisible) return null
    return (
        <Button className="min-h-11" onPress={onPress}>
            <ButtonText>Try again</ButtonText>
        </Button>
    )
}
