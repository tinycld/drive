// Says to each drop target and list below it if the person sees it. A page stays mounted behind the next one and a
// closed drawer stays mounted outside the screen, and a device gives their views places in the window as for any other
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { useWorkspaceStore } from '@tinycld/core/client/lib/stores/workspace-store'
import { useIsFocused } from 'one'
import { createContext, type ReactNode, useContext, useRef } from 'react'

interface Layer {
    isSeen: () => boolean
    front: number
}

const DropLayer = createContext<Layer>({ isSeen: () => true, front: 0 })

export const useDropLayer = () => useContext(DropLayer)

function LayerOf({
    isSeen,
    front,
    children,
}: {
    isSeen: boolean
    front: number
    children: ReactNode
}) {
    const latest = useRef(isSeen)
    latest.current = isSeen
    const layer = useRef<Layer>({ isSeen: () => latest.current, front })
    return <DropLayer.Provider value={layer.current}>{children}</DropLayer.Provider>
}

/** A page of the list: only the one in front is seen. */
export function PageDropLayer({ children }: { children: ReactNode }) {
    return (
        <LayerOf isSeen={useIsFocused()} front={0}>
            {children}
        </LayerOf>
    )
}

/** The sidebar: on a phone it is a drawer, which is seen only when it is open. It is in front of its page. */
export function SidebarDropLayer({ children }: { children: ReactNode }) {
    const isPhone = useBreakpoint() === 'mobile'
    const isOpen = useWorkspaceStore(s => s.isDrawerOpen)
    return (
        <LayerOf isSeen={!isPhone || isOpen} front={1}>
            {children}
        </LayerOf>
    )
}
