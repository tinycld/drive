// The sign-in by code at a link: who it is for, its forms and its texts

import { z } from '@tinycld/core/client/ui/form'
import { type ItemRole, type ShareRole, strongestRole } from '../shared/roles'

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

const CAN: Record<CodeRole, string> = { commentor: 'comment on', editor: 'edit' }

export const offerText = (role: CodeRole) => `You can ${CAN[role]} this file after you sign in.`

export const signedInText = (email: string, role: CodeRole) =>
    `You are signed in as ${email}. You can ${CAN[role]} this file.`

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
