import { create } from '@tinycld/core/client/lib/store'
import { resetOnUserChange } from '@tinycld/core/client/lib/store-reset'

interface DetailsState {
    /** The item whose details show, or null. */
    itemId: string | null
    show: (itemId: string) => void
    close: () => void
}

export const useDetailsStore = create<DetailsState>()(set => ({
    itemId: null,
    show: itemId => set({ itemId }),
    close: () => set({ itemId: null }),
}))

resetOnUserChange(useDetailsStore)
