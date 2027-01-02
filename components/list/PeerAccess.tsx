import { useIsPackageOpen } from '@tinycld/core/client/lib/use-is-package-open'
import { usePkgAccessResult } from '@tinycld/core/client/lib/use-pkg-access'
import { useEffect } from 'react'
import { View } from 'react-native'
import { loadPeers, peerNames, setPeerLevel, usePeerActionsStore } from '../../lib/peer-actions'

/**
 * Loads what other packages give, so that the opener of a file is known before a press. It also keeps the entries of a
 * package away until the access of the person to it is known. It shows nothing.
 */
export function PeerAccess() {
    useEffect(() => {
        void loadPeers()
    }, [])
    const peers = peerNames()
    const levels = peers.map(peer => <PeerLevel key={peer} peer={peer} />)
    return (
        <>
            {levels}
            <KnownMarker peers={peers} />
        </>
    )
}

// For a spec: only after this, an entry that is not there stays away
function KnownMarker({ peers }: { peers: string[] }) {
    const isKnown = usePeerActionsStore(s => s.isLoaded && peers.every(peer => s.levels.has(peer)))
    if (!isKnown) return null
    return <View testID="drive-peers-known" />
}

// The level of one package is a hook, so each package has its component
function PeerLevel({ peer }: { peer: string }) {
    const { access, isReady } = usePkgAccessResult(peer)
    // False also for an app that the owner turned off, or whose terms wait
    const isOpen = useIsPackageOpen(peer)
    const isKnown = isReady && isOpen !== undefined
    const level = isOpen ? access : 'none'
    useEffect(() => {
        setPeerLevel(peer, isKnown ? level : undefined)
    }, [peer, level, isKnown])
    return null
}
