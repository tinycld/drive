// One run at a time for each item: a second move, trash or restore of an item waits for the first, which can still
// be on its way in parts
const last = new Map<string, Promise<unknown>>()

export function afterEarlier<T>(ids: readonly string[], run: () => Promise<T>): Promise<T> {
    const earlier = ids.flatMap(id => last.get(id) ?? [])
    const result = earlier.length === 0 ? run() : Promise.allSettled(earlier).then(run)
    const ended = result.then(
        () => {},
        () => {}
    )
    for (const id of ids) last.set(id, ended)
    void ended.then(() => {
        for (const id of ids) if (last.get(id) === ended) last.delete(id)
    })
    return result
}
