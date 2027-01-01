/**
 * The rows of My Files and then the stray rows that are not in them. A stray item that the user moved to the top is in
 * both until the server is asked again.
 */
export function mergeStrays<Row extends { id: string }>(
    listed: readonly Row[],
    strays: readonly Row[]
): Row[] {
    const ids = new Set(listed.map(row => row.id))
    return [...listed, ...strays.filter(row => !ids.has(row.id))]
}
