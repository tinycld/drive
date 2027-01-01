import { ITEM_ROLES, type ShareRole } from '../shared/roles'

interface Link {
    role: ShareRole
    is_active: boolean
    expires_at?: number | null
}

export const isOpenLink = (link: Link, now: number) =>
    link.is_active && (!link.expires_at || link.expires_at > now)

// The roles are in the order of their strength, the strongest first
const strength = (role: ShareRole | null) =>
    role === null ? 0 : ITEM_ROLES.length - ITEM_ROLES.indexOf(role)

/** A share that ends (`to` is null) or gets a weaker role. */
export const isLower = (from: ShareRole, to: ShareRole | null) => strength(to) < strength(from)

/**
 * The strongest open link that still gives more than a share will, when the share gets a lower role or ends (`to` is
 * null).
 */
export function linkAboveShare<L extends Link>({
    from,
    to,
    links,
    now,
}: {
    from: ShareRole
    to: ShareRole | null
    links: readonly L[]
    now: number
}): L | undefined {
    if (!isLower(from, to)) return undefined
    return links
        .filter(link => isOpenLink(link, now) && strength(link.role) > strength(to))
        .sort((a, b) => strength(b.role) - strength(a.role))[0]
}
