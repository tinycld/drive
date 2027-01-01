import type { FieldShape, SchemaShape } from '@tinycld/core/server/automation/registry'
import { SHARE_ROLES } from '@tinycld/drive/shared/roles'

const text: FieldShape = { type: 'text' }
const date: FieldShape = { type: 'date' }
const person: FieldShape = { type: 'relation', target: 'users' }
const item: FieldShape = { type: 'relation', target: 'drive/items' }
const role: FieldShape = { type: 'select', options: SHARE_ROLES }

/**
 * The fields that the rules use. Server code cannot import the value of `schema.ts`, so a test compares the two.
 *
 * Never `token` of a share link: who has it has the link.
 */
export const shape: SchemaShape = {
    'drive/items': {
        fields: {
            name: text,
            mime_type: text,
            size: { type: 'number' },
            is_folder: { type: 'boolean' },
            parent: item,
            attached_to: item,
            owner: person,
            trashed_at: date,
        },
    },
    'drive/shares': { fields: { item, user: person, role, created_by: person } },
    'drive/share_links': { fields: { item, role, expires_at: date, created_by: person } },
    // For the name of the person in a rule
    users: { fields: { name: text } },
}
