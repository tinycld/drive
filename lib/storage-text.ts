const GB = 1024 ** 3

/** The line of the sidebar. `limit` is the limit of the person, or null. */
export function storageText(used: number, limit: number | null) {
    const usedText = (used / GB).toFixed(2)
    if (limit === null) return `${usedText} GB used`
    return `${usedText} GB of ${(limit / GB).toFixed(0)} GB used`
}
