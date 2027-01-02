import { usePkgAccessResult } from '@tinycld/core/client/lib/use-pkg-access'
import { useEffect } from 'react'
import { peerEntries, setPeerClosed } from '../../lib/peer-actions'

/** Keeps the actions of a package away from a person who has no access to it. It shows nothing. */
export function PeerAccess() {
    return peerEntries().map(entry => <PeerLevel key={entry.package} peer={entry.package} />)
}

// The level of one package is a hook, so each package has its component
function PeerLevel({ peer }: { peer: string }) {
    const { access, isReady } = usePkgAccessResult(peer)
    const isClosed = isReady && access === 'none'
    useEffect(() => {
        setPeerClosed(peer, isClosed)
    }, [peer, isClosed])
    return null
}
