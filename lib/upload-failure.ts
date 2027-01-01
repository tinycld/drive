import { errorToString } from '@tinycld/core/client/lib/errors'
import { log } from '@tinycld/core/client/lib/logger'
import { useToastStore } from '@tinycld/core/client/lib/stores/toast-store'

/** For a failure that has no row of an upload to show it. */
export function showUploadFailure(title: string, error: unknown) {
    log.warn('drive.upload', title, { error: errorToString(error) })
    useToastStore.getState().addToast({
        title,
        body: errorToString(error),
        variant: 'error',
        duration: 5000,
    })
}
