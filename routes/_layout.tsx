import { PageStack } from '@tinycld/core/client/components/PageStack'
import { PackageSidebar } from '@tinycld/core/client/components/workspace/PackageSidebar'
import { View } from 'react-native'
import { DriveSidebar } from '../components/DriveSidebar'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function DriveLayout() {
    return (
        <PackageSidebar sidebar={<DriveSidebar />}>
            <View className="min-h-0 flex-1">
                <PageStack />
            </View>
        </PackageSidebar>
    )
}
