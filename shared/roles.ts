/** The roles of a share. */
export const SHARE_ROLES = ['editor', 'commentor', 'viewer'] as const

/** The roles that a user can have on an item, the strongest first. Only `items.owner` and the server give `owner`. */
export const ITEM_ROLES = ['owner', ...SHARE_ROLES] as const

export type ShareRole = (typeof SHARE_ROLES)[number]
export type ItemRole = (typeof ITEM_ROLES)[number]

export const strongestRole = (roles: readonly ItemRole[]): ItemRole | null =>
    ITEM_ROLES.find(role => roles.includes(role)) ?? null

export const canWrite = (role: ItemRole): boolean => role === 'owner' || role === 'editor'
