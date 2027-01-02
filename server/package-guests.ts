// The guests with a share in drive, who read its shipped reports (`core/package_guests`)
import { hooks, jobs, log } from 'ferrobase:server'
import { providePackageGuests } from '@tinycld/core/server/package-guests'
import { updateGuests } from './guest-rows'

// The rows that `driveShares` asks (`guest-share.ts`), for a list of guests. Also the start of the screens of such a
// guest (`useItemRights`)
providePackageGuests({ hooks, jobs, log }, 'drive', async (userIds, db) => {
    const held = await db.aggregate('drive/access', {
        where: { user: { _in: userIds }, share: { _is_null: false }, hidden: { _eq: false } },
        groupBy: ['user'],
        measures: [{ fn: 'count', as: 'rows' }],
    })
    return held.map(({ group }) => String(group[0]))
})

// A share that starts or ends, also by the cascade of a delete. A new role or the end of a spread changes nothing.
// `access-rows.ts` registers its hook first, so the row of the new share is there
hooks.beforeCommit('drive/shares', async ({ changes, db }) => {
    const users = changes.flatMap(({ record, old }) =>
        record?.user === old?.user && record?.item === old?.item ? [] : [record?.user, old?.user]
    )
    await updateGuests(db, users)
})
