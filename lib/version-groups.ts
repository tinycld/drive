const dayOf = (date: Date) => date.toDateString()

function dayLabel(date: Date, now: Date) {
    // By the calendar: a day does not always have 24 hours
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
    if (dayOf(date) === dayOf(now)) return 'Today'
    if (dayOf(date) === dayOf(yesterday)) return 'Yesterday'
    return date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })
}

/** The versions of each day. The rows come newest first, and keep that order. */
export function groupByDay<Row extends { created_at: string | number }>(
    rows: readonly Row[],
    now: Date
) {
    const groups: { day: string; label: string; versions: Row[] }[] = []
    for (const row of rows) {
        const date = new Date(row.created_at)
        const last = groups.at(-1)
        if (last?.day === dayOf(date)) last.versions.push(row)
        else groups.push({ day: dayOf(date), label: dayLabel(date, now), versions: [row] })
    }
    return groups
}
