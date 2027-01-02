import { type Toast, useToastStore } from '@tinycld/core/client/lib/stores/toast-store'

/** Long enough to read the message and to reach its action */
export const UNDO_MS = 10_000
/** A message that names what did not move takes longer to read */
export const READ_MS = 30_000

interface Offer extends Pick<Toast, 'title' | 'body' | 'variant' | 'duration'> {
    /** Absent: nothing can be taken back */
    undo?: () => void
}

/** A message with one "Undo". It goes away at the press: a second one would report a failure. */
export function offerUndo({ undo, ...toast }: Offer) {
    const takeBack = () => {
        const { toasts, removeToast } = useToastStore.getState()
        const own = toasts.find(other => other.action?.onPress === takeBack)
        if (own) removeToast(own.id)
        undo?.()
    }
    const action = undo ? { label: 'Undo', onPress: takeBack } : undefined
    useToastStore.getState().addToast({ ...toast, action })
}
