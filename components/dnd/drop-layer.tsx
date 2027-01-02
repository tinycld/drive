// Says to each drop target and list if the person sees it. A page stays mounted behind the next one and a closed drawer
// stays mounted outside the screen, and a device gives their views places in the window as for any other
import { IsFocusedContext } from '@react-navigation/native'
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { useWorkspaceStore } from '@tinycld/core/client/lib/stores/workspace-store'
import { createContext, type ReactNode, use, useRef } from 'react'

interface Layer {
    isSeen: () => boolean
    front: number
}

const DropLayer = createContext<Layer | null>(null)

/**
 * The layer of the caller. With none around it, it is its page, which is seen only in front. So a page needs no wrapper
 * that it can forget. Outside all pages nothing says that it is behind.
 */
export function useDropLayer(): Layer {
    const around = use(DropLayer)
    const isBehind = use(IsFocusedContext) === false
    const latest = useRef(isBehind)
    latest.current = isBehind
    const page = useRef<Layer>({ isSeen: () => !latest.current, front: 0 })
    return around ?? page.current
}

/** The sidebar: on a phone it is a drawer, which is seen only when it is open. It is in front of its page. */
export function SidebarDropLayer({ children }: { children: ReactNode }) {
    const isPhone = useBreakpoint() === 'mobile'
    const isOpen = useWorkspaceStore(s => s.isDrawerOpen)
    const latest = useRef(true)
    latest.current = !isPhone || isOpen
    const layer = useRef<Layer>({ isSeen: () => latest.current, front: 1 })
    return <DropLayer.Provider value={layer.current}>{children}</DropLayer.Provider>
}
