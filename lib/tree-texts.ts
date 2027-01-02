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
    reason: string | null
) {
    const count = `${number(moved)} of ${number(moved + left.length)} moved.`
    const text = `${count} Not moved: ${someNames(left.map(item => item.name))}.`
    return reason ? `${text} ${reason}` : text
}
