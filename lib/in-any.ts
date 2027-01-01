import { type eq, or } from '@tanstack/db'

// The server takes at most 100 values in one `_in`
const PER_LIST = 100

type Condition = ReturnType<typeof eq<string>>

/** `inArray` for a list of any length: `part` makes the condition of at most 100 of the values. */
export function inAny(values: readonly string[], part: (some: string[]) => Condition): Condition {
    const lists = [part(values.slice(0, PER_LIST))]
    for (let at = PER_LIST; at < values.length; at += PER_LIST) {
        lists.push(part(values.slice(at, at + PER_LIST)))
    }
    const [first, second, ...rest] = lists
    return second ? or(first, second, ...rest) : first
}
