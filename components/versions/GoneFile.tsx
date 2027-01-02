import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Text, View } from 'react-native'

/** For an address of a file that does not exist, or that the person cannot read. */
export function GoneFile({ onBack }: { onBack: () => void }) {
    return (
        <View className="flex-1 items-center justify-center gap-3 bg-background p-5">
            <Text className="text-center text-sm text-muted-foreground">
                This file does not exist.
            </Text>
            <Button variant="outline" size="sm" onPress={onBack}>
                <ButtonText>Back to Drive</ButtonText>
            </Button>
        </View>
    )
}
