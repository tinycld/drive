// The bytes that drive counts against the storage limits, and the label of a version
import { cron, hooks, jobs, log, reject } from 'ferrobase:server'
import { registerStorageSources } from '@tinycld/core/server/quota/storage-source'

// All the sources of the package go in this one call. The owner of the item pays for its versions
registerStorageSources({ cron, hooks, jobs, log, reject }, [
    { package: 'drive', collection: 'drive/items', sizeField: 'size', ownerField: 'owner' },
    { package: 'drive', collection: 'drive/versions', sizeField: 'size', ownerField: 'owner' },
])

const trimmed = (label: string | null | undefined) => label?.trim() || null

hooks.before('drive/versions', 'create', ({ record }) => {
    record.label = trimmed(record.label)
})
hooks.before('drive/versions', 'update', ({ record }) => {
    record.label = trimmed(record.label)
})
