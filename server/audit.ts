// Each manager reads the audit log, and a manager cannot read the files of another user. So the log has no name and no
// description of an item
import { hooks } from 'ferrobase:server'
import { auditCollection } from '@tinycld/core/server/audit'

auditCollection({ hooks }, 'drive/items', { label: [], redact: ['name', 'description'] })
