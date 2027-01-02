import { usePackage } from '@ferrobase/client/react'
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { useDb } from '@tinycld/core/client/lib/data-context'
import { appHref } from '@tinycld/core/client/lib/org-routes'
import { useRecord } from '@tinycld/core/client/lib/use-record'
import { useRouter } from 'one'
import { useState } from 'react'
import { type CompareMode, comparePlan } from '../lib/compare-mode'
import { downloadItem } from '../lib/download-item'
import schema from '../schema'
import { useDriveRights } from './use-drive-rights'
import { useVersionHistory, type VersionRow } from './use-version-history'

interface Picks {
    selected: string | null
    base: string | null
    mode: CompareMode
}

const NO_PICKS: Picks = { selected: null, base: null, mode: 'none' }

/** The state of the screen of the history. A phone shows the list, or one version. */
export function useHistoryScreen(itemId: string) {
    const items = usePackage('drive').collection(schema.items)
    const { record: item, isLoading } = useRecord(items, itemId)
    const db = useDb()
    const router = useRouter()
    const rights = useDriveRights(itemId)
    const history = useVersionHistory(itemId)
    const isPhone = useBreakpoint() === 'mobile'
    const [picks, setPicks] = useState(NO_PICKS)
    const [asked, setAsked] = useState<'restore' | 'rename' | null>(null)

    const picked = history.versions.find(row => row.id === picks.selected)
    const selected = picked ?? history.versions[0]
    const base = history.versions.find(row => row.id === picks.base)
    const isOpened = picked !== undefined

    const toDrive = () => router.replace(appHref('drive'))
    const leave = () => {
        if (router.canGoBack()) router.back()
        else toDrive()
    }

    return {
        name: item?.name ?? '',
        mimeType: item?.mime_type ?? '',
        history,
        selected,
        baseId: base?.id,
        baseName: base && (base.label || `Version ${base.number}`),
        mode: picks.mode,
        plan: comparePlan(selected, base, picks.mode),
        // An item in the trash is read only, also by its address
        canWrite: item !== undefined && item.trashed_at == null && rights.canWriteFolder,
        isGone: !isLoading && item === undefined,
        toDrive,
        isPhone,
        isListVisible: !isPhone || !isOpened,
        isPreviewVisible: selected !== undefined && (!isPhone || isOpened),
        asked,
        ask: setAsked,
        // The base itself, selected, ends the compare of two
        select: (id: string) =>
            setPicks(now => ({ ...now, selected: id, base: now.base === id ? null : now.base })),
        // A phone shows the list again, and the next tap opens the other version of the two
        pickBase: (id: string) =>
            setPicks(now => ({
                selected: isPhone ? null : (now.selected ?? selected?.id ?? null),
                base: now.base === id ? null : id,
                mode: 'none',
            })),
        setMode: (mode: CompareMode) => setPicks(now => ({ ...now, mode, base: null })),
        back: () => (isPhone && (isOpened || base) ? setPicks(NO_PICKS) : leave()),
        restore: () => {
            setAsked(null)
            if (selected) history.restore.mutate(selected.id, { onSuccess: leave })
        },
        rename: (label: string) => {
            setAsked(null)
            if (selected) history.rename(selected.id, label)
        },
        download: (version: VersionRow) => {
            if (!db || !item || !version.file) return
            void downloadItem(db, {
                id: item.id,
                name: item.name,
                isFolder: false,
                parent: item.parent ?? null,
                ownerId: item.owner,
                file: version.file,
                mimeType: version.mime_type ?? '',
                size: version.size,
            })
        },
    }
}

export type HistoryScreenState = ReturnType<typeof useHistoryScreen>
