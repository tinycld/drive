import type { GroupRoleOption } from '@tinycld/core/client/lib/groups/types'
import type { ShareRole } from '../shared/roles'

export const ROLE_OPTIONS: readonly GroupRoleOption<ShareRole>[] = [
    { value: 'editor', label: 'Editor' },
    { value: 'commentor', label: 'Commentor' },
    { value: 'viewer', label: 'Viewer' },
]

export const roleLabel = (role: string) =>
    ROLE_OPTIONS.find(option => option.value === role)?.label ?? role
