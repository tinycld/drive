/** The text on the row of a share that did not reach all items below its item. Null after the spread. */
export const shareProgressText = (spreadAt: unknown) => (spreadAt == null ? 'Applying…' : null)

interface Share<Role> {
    id: string
    user?: string | null
    role: Role
    spread_at?: unknown
}

/** The rows of the persons of the share dialog. A group has its own part. */
export const personRows = <Role>(shares: readonly Share<Role>[]) =>
    shares.flatMap(({ id, user, role, spread_at }) =>
        user ? [{ id, user, role, progress: shareProgressText(spread_at) }] : []
    )
