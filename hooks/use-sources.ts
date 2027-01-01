import { usePackage } from '@ferrobase/client/react'
import { useUsers } from '@tinycld/core/client/lib/use-users'
import schema from '../schema'
import type { Sources } from './item-query'

export function useSources(): Sources {
    const items = usePackage('drive').collection(schema.items)
    const users = useUsers()
    return { items, users }
}
