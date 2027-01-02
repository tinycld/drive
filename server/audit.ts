// Each manager reads the audit log, and a manager cannot read the files of another user. So the log has no name and no
// description of an item
import { hooks } from 'ferrobase:server'
import { auditCollection } from '@tinycld/core/server/audit'

auditCollection({ hooks }, 'drive/items', { label: [], redact: ['name', 'description'] })
auditCollection({ hooks }, 'drive/shares', {})
// Who has the token has the link
auditCollection({ hooks }, 'drive/share_links', { redact: ['token'] })
// Not for `access`, `item_state`, `item_texts` and `versions`: rights are derived, a star is private, and versions and
// texts come in large numbers
