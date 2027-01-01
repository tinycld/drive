// The triggers of drive for the rules of automation
import { db, hooks, type ReadDb, rpc } from 'ferrobase:server'
import { provideAutomation, type TriggerParts } from '@tinycld/core/server/automation/registry'
import type { AutomationDefinitions, FieldRef } from '@tinycld/core/shared/lib/automation/types'
import { shape } from './shape'

const ITEMS = 'drive/items'
// The people of one new file
const PEOPLE_AT_MOST = 1000
// A filter takes at most 100 values
const GROUPS_AT_ONCE = 100

const FILE_FIELDS: FieldRef[] = [
    'name',
    { key: 'mime_type', label: 'Type' },
    'size',
    { key: 'is_folder', label: 'Is a folder' },
    { key: 'parent', label: 'Folder' },
]

const definitions: AutomationDefinitions = {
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
}

const textOf = (value: unknown) => (typeof value === 'string' && value ? value : null)

/** The members of these groups, at most `atMost`. */
async function membersOf(read: ReadDb, groups: readonly string[], atMost: number) {
    const members: string[] = []
    for (let at = 0; at < groups.length && members.length < atMost; at += GROUPS_AT_ONCE) {
        const seats = await read.find('group_members', {
            where: { group_id: { _in: groups.slice(at, at + GROUPS_AT_ONCE) } },
            fields: ['user'] as const,
            limit: atMost - members.length,
        })
        members.push(...seats.map(seat => seat.user))
    }
    return members
}

/** The owner of a folder, and the people who have it, also through a group. */
async function peopleOf(read: ReadDb, folderId: string) {
    const folder = await read.get(ITEMS, folderId, { fields: ['owner'] as const })
    const rights = await read.find('drive/access', {
        where: { item: { _eq: folderId }, hidden: { _eq: false } },
        fields: ['user', 'group_id'] as const,
        limit: PEOPLE_AT_MOST,
    })
    const groups = rights.flatMap(right => right.group_id ?? [])
    const direct = rights.flatMap(right => right.user ?? [])
    const members = await membersOf(read, groups, PEOPLE_AT_MOST)
    return [...(folder ? [folder.owner] : []), ...direct, ...members]
}

const fileAdded: TriggerParts = {
    ownerFields: ['attached_to', 'trashed_at'],
    // Who a new file is for: its owner, and each person who can read its folder. So a rule of the owner of a shared
    // folder runs for the file of another person
    async owners(record, { db: read }) {
        const parent = textOf(record.parent)
        const people = parent ? await peopleOf(read, parent) : []
        return [...new Set([String(record.owner), ...people])].slice(0, PEOPLE_AT_MOST)
    },
    // Not an attached image of a document, and not a row of a WebDAV copy that runs
    accepts: record => !textOf(record.attached_to) && record.trashed_at !== 1,
}

provideAutomation('drive', definitions, {
    server: { db, hooks, rpc },
    schema: shape,
    triggers: { 'file-added': fileAdded },
    recordLabels: { [ITEMS]: ({ name }) => String(name ?? '') },
})
