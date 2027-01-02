import type { FlashListRef } from '@shopify/flash-list'
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { type ReactNode, type RefObject, useCallback, useEffect, useId, useRef } from 'react'
import { View, type ViewInstance } from 'react-native'
import type { DrivePage } from '../../hooks/use-drive-page'
import { useMarquee } from '../../hooks/use-marquee'
import { listKeyOf } from '../../hooks/use-selection'
import type { Rect } from '../../lib/marquee'
import { useDropLayer } from '../dnd/drop-layer'
import { lists } from '../dnd/targets'

interface Props<Row> {
    page: DrivePage
    listRef: RefObject<FlashListRef<Row> | null>
    children: ReactNode
}

/** The place of the rows: it scrolls for a drag, and a box drawn on its empty space selects. */
export function ListArea<Row>({ page, listRef, children }: Props<Row>) {
    const isPhone = useBreakpoint() === 'mobile'
    const key = useId()
    const view = useRef<ViewInstance | null>(null)
    const { rect, containerRef } = useMarquee(listKeyOf(page), !isPhone)

    const { isSeen } = useDropLayer()

    useEffect(() => {
        const offset = () => listRef.current?.getAbsoluteLastScrollOffset() ?? 0
        lists.set(key, {
            view: () => view.current,
            isSeen,
            offset,
            scrollBy: delta =>
                listRef.current?.scrollToOffset({
                    offset: Math.max(0, offset() + delta),
                    animated: false,
                }),
        })
        return () => {
            lists.delete(key)
        }
    }, [key, listRef, isSeen])

    const ref = useCallback(
        (node: ViewInstance | null) => {
            view.current = node
            containerRef(node)
        },
        [containerRef]
    )

    return (
        <View ref={ref} testID="drive-list" className="relative min-h-0 flex-1 select-none">
            {/* The rows can be selected, and a row of a grid permits that state */}
            <View role="grid" aria-label="Files" aria-multiselectable className="min-h-0 flex-1">
                {children}
            </View>
            <Marquee rect={rect} />
        </View>
    )
}

function Marquee({ rect }: { rect: Rect | null }) {
    if (!rect) return null
    return (
        <View
            testID="drive-marquee"
            pointerEvents="none"
            className="absolute border border-primary bg-primary/10"
            style={{
                left: rect.left,
                top: rect.top,
                width: rect.right - rect.left,
                height: rect.bottom - rect.top,
            }}
        />
    )
}
