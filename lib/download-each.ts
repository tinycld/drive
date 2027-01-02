/**
 * One after the other: a browser and the share sheet of a device take one file at a time. A change of the user closes the
 * session: the next file would go out as the new one, with the name that the old one knows.
 */
export async function downloadEach<T>(
    session: { readonly isClosed: boolean },
    items: readonly T[],
    download: (item: T) => Promise<void>
) {
    for (const item of items) {
        if (session.isClosed) return
        await download(item)
    }
}
