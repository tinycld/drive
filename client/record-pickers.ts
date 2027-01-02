// How the rule builder of core lists and names an item of drive, through the slot `core.recordPickers`

import type { RecordPickers } from '@tinycld/core/client/lib/automation/record-pickers'
import { useFolderReasons } from '../hooks/use-folder-reasons'

const pickers: RecordPickers = {
    'drive/items': {
        orderBy: 'name',
        name: ({ name }) => String(name ?? ''),
        search: 'name',
        within: 'parent',
        // Two folders can have one name, so each one says where it is
        detail: (item, parent) => {
            if (!item.parent) return 'At the top level'
            return parent ? `In ${String(parent.name)}` : 'In a folder that is not shared with you'
        },
        offers: ({ trashed_at }) => !trashed_at,
        useReasons: useFolderReasons,
    },
}

export default pickers
