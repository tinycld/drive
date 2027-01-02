import { create } from '@tinycld/core/client/lib/store'
import { resetOnUserChange } from '@tinycld/core/client/lib/store-reset'

/** What a dialog of `useFileActions` waits for. */
export type FileAction =
    | { kind: 'copy'; itemId: string; name: string; isTemplate: boolean }
    | { kind: 'trash'; itemId: string; onTrashed?: () => void }

interface FileActionState {
    action: FileAction | null
    ask: (action: FileAction) => void
    close: () => void
}

export const useFileActionStore = create<FileActionState>()(set => ({
    action: null,
    ask: action => set({ action }),
    close: () => set({ action: null }),
}))

resetOnUserChange(useFileActionStore)
