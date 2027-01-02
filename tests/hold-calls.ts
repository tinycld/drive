// Holds the calls of one function of the server on their way out, so that a spec sees the screen during a call
import type { Page } from '@playwright/test'

/** Before the page loads. Each call of `name` waits until `release`, and later ones pass. */
export async function holdCalls(page: Page, name: string) {
    const held: (() => void)[] = []
    let isOpen = false
    await page.routeWebSocket(/.*/, socket => {
        const server = socket.connectToServer()
        socket.onMessage(message => {
            if (!isOpen && String(message).includes(name)) held.push(() => server.send(message))
            else server.send(message)
        })
    })
    return {
        count: () => held.length,
        release: () => {
            isOpen = true
            for (const send of held.splice(0)) send()
        },
    }
}
