import { collection, defineSchema, relation, text } from '@ferrobase/client/schema'
// The two files of drive in `schema/`, copied with no change: a schema cannot import a file of another package
import { canReadItem, canWriteItem } from './schema/drive-rules'

const comments = collection({
    fields: {
        item: relation('drive/items', { required: true, onDelete: 'cascade' }),
        body: text({ required: true }),
    },
    indexes: [{ fields: ['item'] }],
    rules: {
        read: row => canReadItem(row.item),
        create: row => canWriteItem(row.item),
        update: row => canWriteItem(row.item),
        delete: row => canWriteItem(row.item),
    },
})

export default defineSchema({ comments })
