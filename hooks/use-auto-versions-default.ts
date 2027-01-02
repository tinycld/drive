import { newId } from '@ferrobase/client'
import { usePackage } from '@ferrobase/client/react'
import { and, eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import core from '@tinycld/core/schema'

const APP = 'drive'
const NAME = 'auto_versions_default'

/** The setting of the organization. The server takes only the boolean `true` as on. */
export function useAutoVersionsDefault() {
    const settings = usePackage('core').collection(core.settings)
    const { data, isReady } = useLiveQuery({
        queryKey: ['drive-auto-versions-default'],
        query: q =>
            q
                .from({ setting: settings })
                .where(({ setting }) => and(eq(setting.app, APP), eq(setting.name, NAME))),
    })
    const row = data?.[0]
    const save = useMutation({
        mutationFn: (on: boolean) =>
            row
                ? settings.update(row.id, draft => {
                      draft.value = on
                  })
                : settings.insert({ id: newId(), app: APP, name: NAME, value: on }),
    })
    return {
        isOn: row?.value === true,
        isReady,
        setOn: (on: boolean) => save.mutate(on),
    }
}
