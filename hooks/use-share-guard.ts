import { useState } from 'react'
import { isLower, linkAboveShare } from '../lib/link-warning'
import type { ShareRole } from '../shared/roles'
import type { ShareLinks } from './use-share-links'

interface Person {
    id: string
    role: ShareRole
}

interface Shares {
    changeRole: (id: string, role: ShareRole) => void
    remove: (id: string) => void
}

/** Holds a change of a share back while an open link gives more than the share will. */
export function useShareGuard(shares: Shares, links: ShareLinks) {
    const [held, setHeld] = useState<{ person: Person; to: ShareRole | null } | null>(null)

    const apply = ({ id }: Person, to: ShareRole | null) => {
        if (to === null) shares.remove(id)
        else shares.changeRole(id, to)
    }
    const strongest = (person: Person, to: ShareRole | null) =>
        linkAboveShare({ from: person.role, to, links: links.open, now: Date.now() })
    // With no links loaded, each lower role and each removal can leave a link that gives more
    const needsAnswer = (person: Person, to: ShareRole | null) =>
        links.isReady ? strongest(person, to) !== undefined : isLower(person.role, to)

    return {
        isHeld: held !== null,
        isUnknown: !links.isReady,
        /** The link that still gives more, or undefined when the user closed or lowered it. */
        link: held ? strongest(held.person, held.to) : undefined,
        change: (person: Person, to: ShareRole | null) => {
            if (needsAnswer(person, to)) setHeld({ person, to })
            else apply(person, to)
        },
        save: () => {
            if (held) apply(held.person, held.to)
            setHeld(null)
        },
        cancel: () => setHeld(null),
    }
}

export type ShareGuard = ReturnType<typeof useShareGuard>
