import { usePersons } from '@tinycld/core/client/lib/use-persons'
import { useRecord } from '@tinycld/core/client/lib/use-record'
import { useUsers } from '@tinycld/core/client/lib/use-users'

/** A user with their address. A member cannot read the address of another user in `users`. */
export function usePerson(id: string) {
    const { record } = useRecord(useUsers(), id)
    const { persons } = usePersons()
    if (!record) return undefined
    const email = persons.find(person => person.id === id)?.email ?? record.email
    return { ...record, email }
}
