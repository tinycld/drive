// The triggers and actions of drive for the rules of automation, as pure data
import type { AutomationDefinitions, FieldRef } from '@tinycld/core/shared/lib/automation/types'

const ITEMS = 'drive/items'

const FILE_FIELDS: FieldRef[] = [
    'name',
    { key: 'mime_type', label: 'Type' },
    'size',
    { key: 'is_folder', label: 'Is a folder' },
    { key: 'parent', label: 'Folder', relationMatch: { is_folder: true } },
]

export const definitions: AutomationDefinitions = {
    // No trigger on a change of an item: the action `move-to-folder` would start it again, with no end (`move-action.ts`)
    triggers: [
        {
            id: 'file-added',
            label: 'A file is added',
            collection: ITEMS,
            on: 'create',
            fields: FILE_FIELDS,
        },
        {
            id: 'file-shared',
            label: 'A file is shared with me',
            collection: 'drive/shares',
            on: 'create',
            fields: [
                { key: 'item', label: 'File' },
                { key: 'role', label: 'Access level' },
                { key: 'created_by', label: 'Shared by' },
            ],
        },
        {
            // A link is public to each person who has its address, so an organization watches for a new one
            id: 'share-link-created',
            label: 'A public link is created',
            collection: 'drive/share_links',
            on: 'create',
            ownerField: 'created_by',
            fields: [
                { key: 'item', label: 'File' },
                { key: 'role', label: 'Access level' },
                { key: 'expires_at', label: 'Expires' },
                { key: 'created_by', label: 'Created by' },
            ],
        },
    ],
    actions: [
        {
            id: 'move-to-folder',
            label: 'Move to folder',
            // Not a record action: its write has no user in the hooks, so the checks of a move would not run
            kind: 'native',
            params: [
                {
                    key: 'parent',
                    label: 'Destination folder',
                    type: 'relation',
                    relationTarget: ITEMS,
                    relationMatch: { is_folder: true },
                },
            ],
        },
    ],
}
