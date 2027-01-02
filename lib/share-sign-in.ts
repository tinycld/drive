// The sign-in by code at a link: who it is for, its forms and its texts

import { z } from '@tinycld/core/client/ui/form'
import { type ItemRole, SHARE_ROLES, type ShareRole, strongestRole } from '../shared/roles'

export type CodeRole = 'commentor' | 'editor'

/**
 * The role that a code gives this visitor, or null when the page offers no code. A viewer link gives none, and a code
 * never signs in an account of the organization. A guest gets it only when it gives more than the guest has.
 */
export function offeredRole(
    link: ShareRole,
    account: { role: string } | null,
    ownRole: string | null
): CodeRole | null {
    if (link === 'viewer') return null
    if (account === null) return link
    if (account.role !== 'guest') return null
    const own = ownRole as ItemRole | null
    const hasIt = own !== null && strongestRole([own, link]) === own
    return hasIt ? null : link
}

/**
 * The role in the line of a signed-in guest, or null for no line: the stronger of the own share and, after a sign-in on
 * the page, of the link. `offered` is the role that a code can still give.
 */
export function lineRole(
    link: ShareRole,
    account: { role: string } | null,
    ownRole: string | null,
    hasSignedIn: boolean,
    offered: CodeRole | null
): ShareRole | null {
    if (account?.role !== 'guest') return null
    const own = SHARE_ROLES.find(role => role === ownRole) ?? null
    if (hasSignedIn) return own ? (strongestRole([own, link]) as ShareRole) : link
    return offered === null ? own : null
}

const CAN: Record<ShareRole, string> = { viewer: 'view', commentor: 'comment on', editor: 'edit' }
// With no editor of a package, the page of the link only shows the file
const IN_DRIVE = 'open this file in Drive'

const can = (role: ShareRole, hasEditor: boolean) =>
    hasEditor ? `${CAN[role]} this file` : IN_DRIVE

export const offerText = (role: CodeRole, hasEditor: boolean) =>
    `You can ${can(role, hasEditor)} after you sign in.`

export const signedInText = (email: string, role: ShareRole, hasEditor: boolean) =>
    `You are signed in as ${email}. You can ${can(role, hasEditor)}.`

export const emailSchema = z.object({
    email: z.string().trim().pipe(z.email('Enter a valid email address')),
})

export const codeSchema = z.object({
    code: z
        .string()
        .trim()
        .regex(/^\d{6}$/, 'Enter the code of 6 digits'),
    // Empty: the server makes a name from the address
    name: z.string().trim().max(200, 'Write a name of 200 characters or less'),
})

export type EmailValues = z.infer<typeof emailSchema>
export type CodeValues = z.infer<typeof codeSchema>
