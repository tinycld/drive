import { type eq, or } from '@tanstack/db'

// The server takes at most 100 values in one `_in`
const PER_LIST = 100

type Condition = ReturnType<typeof eq<string>>

/**
 * `inArray` for more than 100 values: `part` makes the condition of at most 100 of them. Only for up to about 200 values:
 * the server refuses a filter of more than 256 nodes, and each value is one. A longer list needs more than one query.
 */
export function inAny(values: readonly string[], part: (some: string[]) => Condition): Condition {
    const lists = [part(values.slice(0, PER_LIST))]
    for (let at = PER_LIST; at < values.length; at += PER_LIST) {
        lists.push(part(values.slice(at, at + PER_LIST)))
    }
    const [first, second, ...rest] = lists
    return second ? or(first, second, ...rest) : first
}
