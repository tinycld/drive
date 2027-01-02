import { ContentHeading } from '@tinycld/core/client/components/ContentHeading'
import { DocumentTitle } from '@tinycld/core/client/components/DocumentTitle'
import { PressableLink } from '@tinycld/core/client/components/PressableLink'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Text, View } from 'react-native'
import { sharePageHref } from '../../lib/share-routing'

/** A folder below the one of the link that is not there any more. */
export function FolderGone({ token }: { token: string }) {
    return (
        <View className="flex-1 items-center justify-center gap-4 bg-background p-6">
            <DocumentTitle title="Folder not found" includeOrg={false} />
            <ContentHeading
                aria-level={1}
                className="text-center text-xl font-semibold text-foreground"
            >
                This folder is not there any more.
            </ContentHeading>
            <PressableLink href={sharePageHref(token)} className="min-h-11 justify-center">
                <Text className="font-semibold text-link">Open the shared folder</Text>
            </PressableLink>
        </View>
    )
}

/** The last load failed. The list stays, as it was. */
export function StaleNotice({ isVisible, onRetry }: { isVisible: boolean; onRetry: () => void }) {
    if (!isVisible) return null
    return (
        <View className="flex-row items-center gap-3 border-b border-border bg-surface-secondary px-4 py-1">
            <Text role="status" className="flex-1 text-sm text-foreground">
                The list could not be loaded again.
            </Text>
            <Button variant="outline" className="min-h-11" onPress={onRetry}>
                <ButtonText>Try again</ButtonText>
            </Button>
        </View>
    )
}
