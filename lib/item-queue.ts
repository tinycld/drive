// One run at a time for each item: a second move, trash or restore of an item waits for the first, which can still
// be on its way in parts

interface Entry {
    ended: Promise<void>
    isStarted: boolean
    isTakenBack: boolean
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

/** Gives `undefined` for a run that was taken back before it started. */
export function afterEarlier<T>(
    ids: readonly string[],
    run: () => Promise<T>,
    isInClient: () => boolean = () => false
): Promise<T | undefined> {
    const earlier = entriesOf(ids)
        .filter(holds)
        .map(entry => entry.ended)
    const entry: Entry = {
        ended: Promise.resolve(),
        isStarted: false,
        isTakenBack: false,
        isInClient,
    }
    const start = () => {
        if (entry.isTakenBack) return Promise.resolve(undefined)
        entry.isStarted = true
        return run()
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

/** For "Stop": the runs of these items that wait do not start. */
export function takeBack(ids: readonly string[]) {
    for (const entry of entriesOf(ids)) {
        if (!entry.isStarted) entry.isTakenBack = true
    }
}

/** A run says where it puts items: their screen can have left them before the next run starts. */
export function notePlace(ids: readonly string[], parent: string | null) {
    for (const id of ids) places.set(id, parent)
}

export function placeOf(item: { id: string; parent?: string | null }) {
    const noted = places.get(item.id)
    return noted === undefined ? item.parent || null : noted
}
