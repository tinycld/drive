import { usePkgAccessResult } from '@tinycld/core/client/lib/use-pkg-access'
import { useEffect } from 'react'
import { loadPeers, peerNames, setPeerLevel } from '../../lib/peer-actions'

/**
 * Loads what other packages give, so that the opener of a file is known before a press. It also keeps the entries of a
 * package away until the access of the person to it is known. It shows nothing.
 */
export function PeerAccess() {
    useEffect(() => {
        void loadPeers()
    }, [])
    return peerNames().map(peer => <PeerLevel key={peer} peer={peer} />)
}

// The level of one package is a hook, so each package has its component
function PeerLevel({ peer }: { peer: string }) {
    const { access, isReady } = usePkgAccessResult(peer)
    useEffect(() => {
        setPeerLevel(peer, isReady ? access : undefined)
    }, [peer, access, isReady])
    return null
}
