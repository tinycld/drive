import { DocumentTitle } from '@tinycld/core/client/components/DocumentTitle'
import { PageHeading } from '@tinycld/core/client/components/PageHeading'
import { View } from 'react-native'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function DrivePage() {
    return (
        <View className="flex-1 bg-background p-4">
            <DocumentTitle pkg="Drive" />
            <PageHeading className="text-lg font-semibold text-foreground">My Files</PageHeading>
        </View>
    )
}
