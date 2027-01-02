// The public routes of a link, and their answers. Each request goes with the session of the link, through `request` of
// `useShareSession`

import type { useShareSession } from '@tinycld/core/client/lib/share-session'
import { z } from 'zod'
import { timedRefusal } from './share-texts'

export const SHARE_API = '/api/drive/share'

export type ShareRequest = ReturnType<typeof useShareSession>['request']

export const documentSchema = z.object({
    name: z.string(),
    mimeType: z.string(),
    isFolder: z.boolean(),
    updated: z.number().optional(),
    expiresAt: z.number().nullish(),
    orgName: z.string().optional(),
    // A folder has no file
    size: z.number().optional(),
    fileUrl: z.string().optional(),
    fileUrlEndsAt: z.number().optional(),
    // A large file with no free place of its link: its preview cannot load now
    isBusy: z.boolean().optional(),
    // The link of a demo: the page offers no sign-in by code
    hasNoCode: z.boolean().optional(),
    // A file with no content yet has no size and no address
    hasNoContent: z.boolean().optional(),
})

const itemSchema = z.object({
    id: z.string(),
    name: z.string(),
    isFolder: z.boolean(),
    mimeType: z.string(),
    size: z.number(),
    updated: z.number().optional(),
    thumbUrl: z.string().optional(),
    hasNoContent: z.boolean().optional(),
})

const folderSchema = z.object({ id: z.string(), name: z.string() })

export const listSchema = z.object({
    folder: folderSchema,
    path: z.array(folderSchema),
    items: z.array(itemSchema),
    next: z.object({ name: z.string(), id: z.string(), isFolder: z.boolean() }).nullable(),
})

export const addressesSchema = z.array(z.string().nullable())
export const fileUrlSchema = z.object({ fileUrl: z.string() })
export const zipUrlSchema = z.object({ url: z.string() })

export type SharedDocument = z.infer<typeof documentSchema>
export type SharedItem = z.infer<typeof itemSchema>
export type SharedFolderRef = z.infer<typeof folderSchema>

/** The answer of a route below `/share/`. With `body`, the request is a POST. */
export async function readShared<T>(
    request: ShareRequest,
    path: string,
    schema: z.ZodType<T>,
    body?: object
): Promise<T> {
    const init = body && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    }
    const response = await timedRefusal(request(`${SHARE_API}/${path}`, init))
    return schema.parse(await response.json())
}
