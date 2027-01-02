import { usePersons } from '@tinycld/core/client/lib/use-persons'

/** The address, in lower case, and the name of each of these users. */
export function useHolders(ids: ReadonlySet<string>) {
    const { persons } = usePersons()
    return new Map(
        persons.flatMap(({ id, name, email }) =>
            email && ids.has(id) ? [[email.toLowerCase(), name || email] as const] : []
        )
    )
}
