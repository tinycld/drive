import { create } from '@tinycld/core/client/lib/store'
import { resetOnUserChange } from '@tinycld/core/client/lib/store-reset'

interface DriveUIState {
    searchQuery: string
    setSearchQuery: (query: string) => void
    /** The folders of the sidebar that the user opened or closed. */
    openFolders: Record<string, boolean>
    setFolderOpen: (id: string, isOpen: boolean) => void
    /** The file in the preview. The address has it too (`hooks/use-preview-sync.ts`). */
    previewId: string | null
    openPreview: (id: string) => void
    closePreview: () => void
}

export const useDriveUIStore = create<DriveUIState>()(set => ({
    searchQuery: '',
    setSearchQuery: searchQuery => set({ searchQuery }),
    openFolders: {},
    setFolderOpen: (id, isOpen) =>
        set(state => ({ openFolders: { ...state.openFolders, [id]: isOpen } })),
    previewId: null,
    openPreview: previewId => set({ previewId }),
    closePreview: () => set({ previewId: null }),
}))

resetOnUserChange(useDriveUIStore)
