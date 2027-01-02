// One run at a time for each item: a second move, trash or restore of an item waits for the first, which can still
// be on its way in parts

interface Entry {
    ended: Promise<void>
    ids: readonly string[]
    isStarted: boolean
    /** The items that "Stop" took back */
    taken: Set<string>
    /** True: the write of the run is in the queue of the client, which keeps the order, so no run waits for it */
    isInClient: () => boolean
}

const pending = new Map<string, Set<Entry>>()
/** Where the runs that are there put an item, for a run that waits behind them */
const places = new Map<string, string | null>()

const entriesOf = (ids: readonly string[]) => [
    ...new Set(ids.flatMap(id => [...(pending.get(id) ?? [])])),
]

const holds = (entry: Entry) => !(entry.isStarted && entry.isInClient())

/**
 * `run` gets the items that "Stop" took back while it waited: it goes on with the others. Gives `undefined` for a run
 * whose items were all taken back. `onWait` is called for a run that waits, and what it gives when the wait ends.
 */
export function afterEarlier<T>(
    ids: readonly string[],
    run: (taken: ReadonlySet<string>) => Promise<T>,
    isInClient: () => boolean = () => false,
    onWait?: () => () => void
): Promise<T | undefined> {
    const earlier = entriesOf(ids)
        .filter(holds)
        .map(entry => entry.ended)
    const entry: Entry = {
        ended: Promise.resolve(),
        ids,
        isStarted: false,
        taken: new Set(),
        isInClient,
    }
    const endWait = earlier.length === 0 ? undefined : onWait?.()
    const start = () => {
        endWait?.()
        if (ids.every(id => entry.taken.has(id))) return Promise.resolve(undefined)
        entry.isStarted = true
        return run(entry.taken)
    }
    const result = earlier.length === 0 ? start() : Promise.all(earlier).then(start)
    // It never fails, so the `all` above waits for each earlier run
    entry.ended = result.then(
        () => end(ids, entry),
        () => end(ids, entry)
    )
    for (const id of ids) pending.set(id, (pending.get(id) ?? new Set()).add(entry))
    return result
}

function end(ids: readonly string[], entry: Entry) {
    for (const id of ids) {
        const entries = pending.get(id)
        entries?.delete(entry)
        if (entries?.size) continue
        pending.delete(id)
        places.delete(id)
    }
}

/** For "Stop": the runs that wait leave these items. Gives the items that a run left now. */
export function takeBack(ids: readonly string[]) {
    const taken = new Set<string>()
    const waiting = entriesOf(ids).filter(entry => !entry.isStarted)
    for (const entry of waiting) {
        for (const id of entry.ids) {
            if (!ids.includes(id) || entry.taken.has(id)) continue
            entry.taken.add(id)
            taken.add(id)
        }
    }
    return taken
}

/** A run says where it puts items: their screen can have left them before the next run starts. */
export function notePlace(ids: readonly string[], parent: string | null) {
    for (const id of ids) places.set(id, parent)
}

export function placeOf(item: { id: string; parent?: string | null }) {
    const noted = places.get(item.id)
    return noted === undefined ? item.parent || null : noted
}
