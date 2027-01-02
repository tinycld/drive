// How many times the app draws the row of a file. A count does not change with the speed of the machine, as a time
// does. React tells each commit to its developer tools, in a release build also: this stands in their place, so the
// app has nothing of its own for the test
import type { Page } from '@playwright/test'

/** Call it before the app loads. */
export const countRowDraws = (page: Page) =>
    page.addInitScript(() => {
        interface Fiber {
            flags: number
            memoizedProps: { item?: { name?: unknown }; children?: unknown } | null
            alternate: Fiber | null
            child: Fiber | null
            sibling: Fiber | null
        }
        // The menu around a row or a card takes the item and the row itself, and React enters it each time that the
        // row is drawn
        const isRow = ({ memoizedProps }: Fiber) =>
            !!memoizedProps?.children && /^note-\d+\.txt$/.test(String(memoizedProps.item?.name))
        const counted = { rowDraws: 0 }
        const onCommitFiberRoot = (_: number, root: { current: Fiber }) => {
            const stack = [root.current]
            for (let fiber = stack.pop(); fiber; fiber = stack.pop()) {
                const old = fiber.alternate
                if (fiber.sibling) stack.push(fiber.sibling)
                // React did not enter a subtree that has the same children as before
                if (fiber.child && old?.child !== fiber.child) stack.push(fiber.child)
                // The first flag says that the component ran. A new one has no old self
                if (isRow(fiber) && (!old || fiber.flags & 1)) counted.rowDraws++
            }
        }
        Object.assign(window, {
            counted,
            __REACT_DEVTOOLS_GLOBAL_HOOK__: {
                supportsFiber: true,
                renderers: new Map(),
                inject: () => 1,
                checkDCE: () => {},
                onCommitFiberRoot,
                onCommitFiberUnmount: () => {},
                onPostCommitFiberRoot: () => {},
            },
        })
    })

export const rowDraws = (page: Page) =>
    page.evaluate(() => (window as unknown as { counted: { rowDraws: number } }).counted.rowDraws)
