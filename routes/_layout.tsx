import { PageStack } from '@tinycld/core/client/components/PageStack'
import { SidebarNav } from '@tinycld/core/client/components/sidebar-primitives'
import { PackageSidebar } from '@tinycld/core/client/components/workspace/PackageSidebar'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function DriveLayout() {
    return (
        <PackageSidebar sidebar={<SidebarNav>{null}</SidebarNav>}>
            <PageStack />
        </PackageSidebar>
    )
}
