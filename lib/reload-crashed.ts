interface Loaded {
    status: string
    cleanup: (options?: { dependents: boolean }) => Promise<void>
}

/** Starts a failed read again. `reload` rejects while a collection is crashed, so clean up first what crashed. */
export async function reloadCrashed(
    source: Loaded | null,
    query: (Loaded & { reload: () => Promise<unknown> }) | undefined
) {
    const isFailed = (status: string) => status === 'crashed' || status === 'error'
    if (source && isFailed(source.status)) await source.cleanup({ dependents: true })
    if (query && isFailed(query.status)) await query.cleanup()
    await query?.reload()
}
