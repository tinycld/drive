import { usePkgAccessResult } from '@tinycld/core/client/lib/use-pkg-access'
import { useEffect } from 'react'
import { loadPeerActions, peerEntries, setPeerAllowed } from '../../lib/peer-actions'

/**
 * Loads the actions of other packages with the list, so that the opener of a file is known before a press. It also keeps
 * the actions of a package away until the access of the person to it is known. It shows nothing.
 */
export function PeerAccess() {
    useEffect(() => {
        void loadPeerActions()
    }, [])
    return peerEntries().map(entry => <PeerLevel key={entry.package} peer={entry.package} />)
}

// The level of one package is a hook, so each package has its component
function PeerLevel({ peer }: { peer: string }) {
    const { access, isReady } = usePkgAccessResult(peer)
    const isAllowed = isReady && access !== 'none'
    useEffect(() => {
        setPeerAllowed(peer, isAllowed)
    }, [peer, isAllowed])
    return null
}
