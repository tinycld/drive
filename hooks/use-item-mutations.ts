import { newId } from '@ferrobase/client'
import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import schema from '../schema'
import type { RowMarks } from './use-row-marks'

export function useItemMutations(marks: RowMarks) {
    const { userId } = useFerrobase()
    const states = usePackage('drive').collection(schema.item_state)
    const toggleStar = useMutation({
        mutationFn: function* (itemId: string) {
            if (!userId) return
            const state = marks.stateByItem.get(itemId)
            if (!state) {
                yield states.insert({ id: newId(), item: itemId, user: userId, is_starred: true })
                return
            }
            yield states.update(state.id, draft => {
                draft.is_starred = !state.is_starred
            })
        },
    })
    return { toggleStar: (itemId: string) => toggleStar.mutate(itemId) }
}
