import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Text, View } from 'react-native'

interface GoneFileProps {
    /** The read failed: the file can be there. */
    isError: boolean
    onRetry: () => void
    onBack: () => void
}

/** For an address of a file that does not exist, that the person cannot read, or that did not load. */
export function GoneFile({ isError, onRetry, onBack }: GoneFileProps) {
    const action = isError
        ? { text: 'This file did not load.', label: 'Try again', press: onRetry }
        : { text: 'This file does not exist.', label: 'Back to Drive', press: onBack }
    return (
        <View className="flex-1 items-center justify-center gap-3 bg-background p-5">
            <Text className="text-center text-sm text-muted-foreground">{action.text}</Text>
            <Button variant="outline" size="sm" onPress={action.press}>
                <ButtonText>{action.label}</ButtonText>
            </Button>
        </View>
    )
}
