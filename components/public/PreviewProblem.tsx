import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Dialog } from '@tinycld/core/client/ui/dialog'
import { Text } from 'react-native'

interface PreviewProblemProps {
    title: string
    text: string
    onClose: () => void
    /** Not there when another try cannot help. */
    onRetry?: () => void
}

/** In the place of the preview of a file that the page cannot show. */
export function PreviewProblem({ title, text, onClose, onRetry }: PreviewProblemProps) {
    return (
        <Dialog isOpen onClose={onClose} title={title} testID="file-preview-modal">
            <Dialog.Body>
                <Text role="alert" className="text-base text-foreground">
                    {text}
                </Text>
                <RetryButton onPress={onRetry} />
            </Dialog.Body>
        </Dialog>
    )
}

function RetryButton({ onPress }: { onPress?: () => void }) {
    if (!onPress) return null
    return (
        <Button className="mt-4 min-h-11 self-start" onPress={onPress}>
            <ButtonText>Try again</ButtonText>
        </Button>
    )
}
