import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { useRouter } from 'one'
import { Text, View } from 'react-native'
import { versionHistoryHref } from '../../client/version-history-href'

export function VersionsTab({ itemId, isVisible }: { itemId: string; isVisible: boolean }) {
    const router = useRouter()
    if (!isVisible) return null
    return (
        <View className="items-start gap-2 p-4">
            <Text className="text-xs text-muted-foreground">
                See, name and restore the earlier versions of this file.
            </Text>
            <Button
                variant="outline"
                size="sm"
                onPress={() => router.push(versionHistoryHref(itemId))}
            >
                <ButtonText>Open version history</ButtonText>
            </Button>
        </View>
    )
}
