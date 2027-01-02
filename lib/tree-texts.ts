// The texts of a move, a move to the trash and an undo that go in parts

const NAMED = 3

const number = (count: number) => count.toLocaleString('en-US')

export const progressText = (verb: string, done: number, total: number) =>
    `${verb} ${number(done)} of ${number(total)}`

const items = (count: number) => (count === 1 ? '1 item' : `${number(count)} items`)

export const waitingText = (count: number) => `Waiting for an earlier change: ${items(count)}`

/** After "Stop", for the items that a waiting change leaves out */
export const notStartedText = (count: number) => `A later change of ${items(count)} did not start.`

/** Names first, then a count: a run can leave thousands of items. */
export function someNames(names: readonly string[]) {
    const first = names.slice(0, NAMED).join(', ')
    const more = names.length - NAMED
    return more > 0 ? `${first} and ${number(more)} more` : first
}

interface NotBack {
    lost: readonly { name: string }[]
    unknown: readonly { name: string }[]
    elsewhere: number
}

/** What an "Undo" could not take back. `head` is "Not moved back". */
export function undoText(
    head: string,
    { lost, unknown, elsewhere }: NotBack,
    reason: string | null
) {
    const names = (items: readonly { name: string }[]) => someNames(items.map(item => item.name))
    const are = elsewhere === 1 ? 'item is' : 'items are'
    return [
        lost.length > 0 ? `${head}: ${names(lost)}.` : null,
        unknown.length > 0 ? `It is not known for: ${names(unknown)}.` : null,
        elsewhere > 0
            ? `${number(elsewhere)} ${are} somewhere else now and did not move back.`
            : null,
        reason,
    ]
        .filter(Boolean)
        .join(' ')
}

export function partialText(
    moved: number,
    left: readonly { name: string }[],
    reason: string | null,
    unknown: readonly { name: string }[] = []
) {
    const total = moved + left.length + unknown.length
    const names = (items: readonly { name: string }[]) => someNames(items.map(item => item.name))
    return [
        `${number(moved)} of ${number(total)} moved.`,
        left.length > 0 ? `Not moved: ${names(left)}.` : null,
        unknown.length > 0 ? `It is not known for: ${names(unknown)}.` : null,
        reason,
    ]
        .filter(Boolean)
        .join(' ')
}
