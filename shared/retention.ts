// Which versions the daily job removes. Pure: no database and no clock of its own.

/** A person who changed the content. A visitor of a share link has no user. */
export interface VersionEditor {
    user?: string
    name: string
}

export interface RetentionRow {
    id: string
    source: 'upload' | 'user' | 'auto'
    label: string | null
    createdAt: number
}

export interface Removal {
    id: string
    /** The next newer version that stays: it gets the editors. */
    into: string
}

const DAY = 24 * 60 * 60 * 1000
const ALL_STAY_FOR = 7 * DAY
const DAYS_STAY_TO = 90 * DAY

/** The Monday of the week, which is the same for each day of one ISO week, also over the change of a year. */
function weekOf(time: number) {
    const daysFromMonday = (new Date(time).getUTCDay() + 6) % 7
    return Math.floor(time / DAY) - daysFromMonday
}

/** The group of which only the newest version stays, or null: the version stays. */
function groupOf({ source, label, createdAt }: RetentionRow, now: number): string | null {
    if (source !== 'auto' || label) return null
    const age = now - createdAt
    if (age <= ALL_STAY_FOR) return null
    if (age <= DAYS_STAY_TO) return `day ${Math.floor(createdAt / DAY)}`
    return `week ${weekOf(createdAt)}`
}

/** The versions of one item that go, newest first. */
export function planRetention(rows: readonly RetentionRow[], now: number): Removal[] {
    const newestFirst = [...rows].sort((a, b) => b.createdAt - a.createdAt)
    const taken = new Set<string>()
    const removals: Removal[] = []
    let stays = ''
    for (const row of newestFirst) {
        const group = groupOf(row, now)
        // The newest of a group is not in `taken`, so a newer version that stays comes before each removal
        if (group === null || !taken.has(group)) {
            if (group !== null) taken.add(group)
            stays = row.id
            continue
        }
        removals.push({ id: row.id, into: stays })
    }
    return removals
}

export function mergeEditors(
    first: readonly VersionEditor[],
    second: readonly VersionEditor[]
): VersionEditor[] {
    const known = new Map<string, VersionEditor>()
    for (const editor of [...first, ...second]) {
        const id = editor.user ?? `name ${editor.name}`
        if (!known.has(id)) known.set(id, editor)
    }
    return [...known.values()]
}
