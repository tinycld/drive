import { usePackage } from '@ferrobase/client/react'
import { and, eq, inArray } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { useMyLiveQuery } from '@tinycld/core/client/lib/use-my-live-query'
import { useState } from 'react'
import schema from '../schema'

// The marks of a row come from other collections, so they are read for the rows near the screen only
const PAGE = 100

function useMarksOfPage(ids: string[]) {
    const shares = usePackage('drive').collection(schema.shares)
    const states = usePackage('drive').collection(schema.item_state)
    const key = ids.join()
    const { data: shared } = useLiveQuery({
        queryKey: ['drive-row-shares', key],
        query: q =>
            ids.length === 0
                ? null
                : q.from({ share: shares }).where(({ share }) => inArray(share.item, ids)),
    })
    const { data: own } = useMyLiveQuery(
        (q, { userId }) =>
            ids.length === 0
                ? null
                : q
                      .from({ state: states })
                      .where(({ state }) => and(eq(state.user, userId), inArray(state.item, ids))),
        { queryKey: ['drive-row-state', key] }
    )
    return { shared: shared ?? [], states: own ?? [] }
}

/** Which rows are shared and which are starred, for the rows near the first one on the screen. */
export function useRowMarks(ids: string[]) {
    const [page, setPage] = useState(0)
    const here = useMarksOfPage(ids.slice(page * PAGE, (page + 1) * PAGE))
    const next = useMarksOfPage(ids.slice((page + 1) * PAGE, (page + 2) * PAGE))
    return {
        shared: new Set([...here.shared, ...next.shared].map(share => share.item)),
        stateByItem: new Map([...here.states, ...next.states].map(state => [state.item, state])),
        /** Give it the place of the first row on the screen. */
        show: (index: number) => setPage(Math.floor(index / PAGE)),
    }
}

export type RowMarks = ReturnType<typeof useRowMarks>
