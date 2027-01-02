import { z } from '@tinycld/core/client/ui/form'
import { isItemName, NAME_TEXT } from '../shared/name'

export const itemNameSchema = z.object({
    name: z
        .string()
        .trim()
        .min(1, 'Enter a name')
        .max(500, 'A name can have 500 characters at most')
        .refine(isItemName, NAME_TEXT),
})

export type ItemNameValues = z.infer<typeof itemNameSchema>
