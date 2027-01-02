// The texts of a move, a move to the trash and an undo that go in parts

const NAMED = 3

const number = (count: number) => count.toLocaleString('en-US')

export const progressText = (verb: string, done: number, total: number) =>
    `${verb} ${number(done)} of ${number(total)}`

/** Names first, then a count: a run can leave thousands of items. */
export function someNames(names: readonly string[]) {
    const first = names.slice(0, NAMED).join(', ')
    const more = names.length - NAMED
    return more > 0 ? `${first} and ${number(more)} more` : first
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
