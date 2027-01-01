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
    // The rows of the marks cover the items near the screen. An item with no row there gets one
    const setStar = useMutation({
        mutationFn: function* ({ ids, isStarred }: { ids: string[]; isStarred: boolean }) {
            if (!userId) return
            const added = ids.filter(id => !marks.stateByItem.has(id))
            const changed = ids.flatMap(id => marks.stateByItem.get(id)?.id ?? [])
            if (changed.length > 0) {
                yield states.update(changed, drafts => {
                    for (const draft of drafts) draft.is_starred = isStarred
                })
            }
            if (isStarred && added.length > 0) {
                yield states.insert(
                    added.map(item => ({ id: newId(), item, user: userId, is_starred: true }))
                )
            }
        },
    })
    return {
        toggleStar: (itemId: string) => toggleStar.mutate(itemId),
        setStar: (ids: string[], isStarred: boolean) => setStar.mutate({ ids, isStarred }),
    }
}
