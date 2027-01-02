import type { Connection } from '@ferrobase/client'
import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { useDb } from '@tinycld/core/client/lib/data-context'
import { log } from '@tinycld/core/client/lib/logger'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { UserError } from '@tinycld/core/client/lib/user-error'
import { One } from 'one'
import { Platform } from 'react-native'
import type { Rpc } from '../ferrobase-rpc'
import { reloadCrashed } from '../lib/reload-crashed'
import schema from '../schema'
import type { ShareRole } from '../shared/roles'

interface Change {
    link: string
    role?: ShareRole
    expiresAt?: number | null
    isActive?: boolean
}

/** The links of an item. Only its owner reads them. */
export function useShareLinks(itemId: string) {
    const links = usePackage('drive').collection(schema.share_links)
    const connection = useFerrobase().connection as Connection<Rpc>
    const url = useDb()?.url ?? ''
    const { data, isReady, isLoadingError, isCrashed, collection } = useLiveQuery({
        queryKey: ['drive-item-links', itemId],
        query: q => q.from({ link: links }).where(({ link }) => eq(link.item, itemId)),
    })
    const rows = data ?? []
    const isError = isLoadingError || isCrashed
    const retry = () => {
        reloadCrashed(links, collection).catch(error => log.error('drive.share-links', error))
    }

    // A native app has no origin of its own
    const addressOf = (token: string) =>
        `${Platform.OS === 'web' ? window.location.origin : url}/p/drive/share/${token}`

    const make = useMutation({
        mutationFn: async (_copies: boolean) =>
            connection.call('drive.makeLink', { item: itemId, role: 'viewer' }),
        onSuccess: ({ token }, copies) => {
            if (copies) copy.mutate(token)
        },
    })
    const change = useMutation({
        mutationFn: async (args: Change) => {
            await connection.call('drive.changeLink', args)
        },
    })
    const copy = useMutation({
        mutationFn: async (token: string) => {
            if (await One.Clipboard.setString(addressOf(token))) return
            throw new UserError('The link was not copied.')
        },
    })

    return {
        isReady: isReady && !isError,
        isError,
        retry,
        open: rows.filter(link => link.is_active),
        hasClosed: rows.some(link => !link.is_active),
        isMaking: make.isPending,
        copied: copy.isSuccess ? copy.variables : null,
        make: (copies = false) => make.mutate(copies),
        copy: (token: string) => copy.mutate(token),
        change: (args: Change) => change.mutate(args),
    }
}

export type ShareLinks = ReturnType<typeof useShareLinks>
export type ShareLink = ShareLinks['open'][number]
