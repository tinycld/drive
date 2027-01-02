// Which folders the save of a rule must check

export const MOVE_REF = 'drive:move-to-folder'

interface StoredAction {
    uid: string
    ref: string
    params?: { parent?: string }
}

interface SavedRule {
    owner: string
    enabled: boolean
    actions?: unknown
}

interface Change {
    record: SavedRule | null
    old: SavedRule | null
}

export interface FolderCheck {
    /** The person whose rights the run has */
    owner: string
    folder: string
    /** The first action with this folder */
    index: number
}

const actionsOf = (rule: SavedRule | null) =>
    (Array.isArray(rule?.actions) ? rule.actions : []) as StoredAction[]

/**
 * Each folder one time for each owner: a rule can have 100 actions with one folder, and the hook of a save has little
 * time.
 */
export function foldersToCheck(changes: readonly Change[]): FolderCheck[] {
    const found = new Map<string, FolderCheck>()
    for (const { record, old } of changes) {
        if (record === null) continue
        // The kept folder is checked too when the rule goes on again, or goes to the person who changes a rule of the
        // organization. A save that turns it off always passes
        const isAsked =
            old !== null && record.enabled && (!old.enabled || record.owner !== old.owner)
        const before = actionsOf(old)
        const keptOf = new Map(before.map(action => [`${action.ref} ${action.uid}`, action]))
        for (const [index, { uid, ref, params }] of actionsOf(record).entries()) {
            const folder = String(params?.parent ?? '')
            if (ref !== MOVE_REF || folder === '') continue
            // A folder that is lost later must not stop a rename
            if (!isAsked && keptOf.get(`${ref} ${uid}`)?.params?.parent === folder) continue
            const key = `${record.owner} ${folder}`
            if (!found.has(key)) found.set(key, { owner: record.owner, folder, index })
        }
    }
    return [...found.values()]
}
