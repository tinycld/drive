import type { VersionEditor } from '../shared/retention'
import type { ComparePlan } from './compare-mode'

interface Version {
    id: string
    number: number
    created_by?: string | null
    editors?: readonly VersionEditor[] | null
}

// An automatic version names all who wrote since the one before it. Another one has only who made it
export const editorsOf = (version: Version): readonly VersionEditor[] => {
    if (version.editors?.length) return version.editors
    return version.created_by ? [{ user: version.created_by, name: '' }] : []
}

/**
 * Who changed what a compare shows. Against the file of now, the edits that are in no version yet are not known.
 */
export function changedBy(versions: readonly Version[], plan: ComparePlan) {
    const shown = versions.find(row => row.id === plan.previewId)
    if (!shown || plan.compare === 'none') return []
    const from =
        plan.compare === 'versions'
            ? (versions.find(row => row.id === plan.otherId)?.number ?? 0)
            : 0
    const isInRange = (row: Version) => {
        if (plan.compare === 'previous') return row.id === shown.id
        if (plan.compare === 'current') return row.number > shown.number
        return row.number > from && row.number <= shown.number
    }
    const people = new Map<string, VersionEditor>()
    const oldestFirst = versions.filter(isInRange).sort((a, b) => a.number - b.number)
    for (const editor of oldestFirst.flatMap(editorsOf)) {
        people.set(editor.user ?? `name ${editor.name}`, editor)
    }
    return [...people.values()]
}
