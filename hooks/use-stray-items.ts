import type { Connection } from '@ferrobase/client'
import { useFerrobase } from '@ferrobase/client/react'
import { useQuery } from '@tanstack/react-query'
import type { Rpc } from '../ferrobase-rpc'

const NONE: string[] = []

/**
 * The ids of own items whose folder the user cannot read, for My Files. The server gives them when the list opens: the
 * answer is not live.
 */
export function useStrayIds(isEnabled: boolean) {
    const { connection, userId } = useFerrobase()
    const { data, isError } = useQuery({
        queryKey: ['drive', 'stray-items', userId],
        // The app has one type of connection, which knows no function
        queryFn: () => (connection as Connection<Rpc>).call('drive.strayItems', null),
        enabled: isEnabled && Boolean(userId),
        refetchOnMount: 'always',
    })
    return {
        ids: isEnabled ? (data?.ids ?? NONE) : NONE,
        isCut: isEnabled && (data?.isCut ?? false),
        isError: isEnabled && isError,
    }
}
