import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Text, View } from 'react-native'

/** In the place of the viewer of the page of one file, while each place of its link is taken. */
export function BusyPreview({ onRetry }: { onRetry: () => void }) {
    return (
        <View className="flex-1 items-center justify-center gap-5 p-8">
            <Text role="alert" className="text-center text-base text-foreground">
                Too many downloads run at this time. Wait until one of them ends, then try again.
            </Text>
            <Button variant="outline" className="min-h-11" onPress={onRetry}>
                <ButtonText>Try again</ButtonText>
            </Button>
        </View>
    )
}
