/** The text on the row of a share that did not reach all items below its item. Null after the spread. */
export const shareProgressText = (spreadAt: unknown) => (spreadAt == null ? 'Applying…' : null)
