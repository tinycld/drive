// A free name for an item beside others: `a.txt`, `a (1).txt`, `a (2).txt`
const MOST_NUMBERS = 1000

// A leading dot is no extension
function split(name: string) {
    const dot = name.lastIndexOf('.')
    return dot <= 0 ? { base: name, ext: '' } : { base: name.slice(0, dot), ext: name.slice(dot) }
}

/** The start of each numbered form of the name, such as `a (` for `a.txt`. */
export const numberedBase = (name: string) => `${split(name).base} (`

/** The name, or its form with the lowest number that `taken` does not have. Null when 1,000 numbers are taken. */
export function freeName(wanted: string, taken: ReadonlySet<string>): string | null {
    if (!taken.has(wanted)) return wanted
    const { base, ext } = split(wanted)
    for (let number = 1; number <= MOST_NUMBERS; number += 1) {
        const name = `${base} (${number})${ext}`
        if (!taken.has(name)) return name
    }
    return null
}
