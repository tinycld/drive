export const DOUBLE_CLICK_MS = 300

/** Each call is one click. True for the second click on one item in time. */
export function createClicks() {
    let last: { id: string; at: number } | null = null
    return (id: string, at: number) => {
        const isSecond = last !== null && last.id === id && at - last.at < DOUBLE_CLICK_MS
        last = isSecond ? null : { id, at }
        return isSecond
    }
}
