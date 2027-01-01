/** The values of the page with this number, from 0. */
export const pageOf = <T>(values: readonly T[], number: number, size: number) =>
    values.slice(number * size, (number + 1) * size)
