/** The name of a row: its parts that show, and no other. */
export const labelOf = (...shown: (string | false | null | undefined)[]) =>
    shown.filter(Boolean).join(' ')
