import { z } from '@tinycld/core/client/ui/form'
import { SHARE_ROLES, type ShareRole } from '../shared/roles'

// The limit of `drive.invite`
const ADDRESSES_AT_MOST = 50

const role = z.enum(SHARE_ROLES)
const address = z.email()

export const inviteSchema = z
    .object({
        /** What is typed in the field of people. A whole address counts as chosen. */
        query: z.string().trim(),
        /** The role that the next person gets. */
        role,
        pending: z.array(z.object({ email: address, name: z.string(), role })),
        message: z.string().trim().max(1000, 'A message can have 1,000 characters at most'),
    })
    .superRefine(({ query, pending }, ctx) => {
        if (query !== '' && !address.safeParse(query).success) {
            ctx.addIssue({
                code: 'custom',
                path: ['query'],
                message: 'Enter an email address, or choose a person from the list',
            })
        }
        if (pending.length + (query === '' ? 0 : 1) > ADDRESSES_AT_MOST) {
            ctx.addIssue({
                code: 'custom',
                path: ['query'],
                message: `You can invite ${ADDRESSES_AT_MOST} addresses at one time`,
            })
        }
    })

export type InviteValues = z.infer<typeof inviteSchema>

export const isAddress = (text: string) => address.safeParse(text.trim()).success

/** The server takes one role in a call, so one call for each role. */
export function invitesOf({ query, role: next, pending }: InviteValues) {
    const all = query === '' ? pending : [...pending, { email: query, role: next }]
    const byRole = new Map<ShareRole, string[]>()
    for (const person of all) {
        byRole.set(person.role, [...(byRole.get(person.role) ?? []), person.email])
    }
    return [...byRole].map(([role, emails]) => ({ role, emails }))
}
