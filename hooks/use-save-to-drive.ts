import { newId } from '@ferrobase/client'
import { useFerrobase, usePackage } from '@ferrobase/client/react'
import type { FilePreviewSource } from '@tinycld/core/client/file-viewer/types'
import { withPreviewFile } from '@tinycld/core/client/file-viewer/with-preview-file'
import { errorToString, isCancelled, isSessionEnd } from '@tinycld/core/client/lib/errors'
import { log } from '@tinycld/core/client/lib/logger'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { notify } from '@tinycld/core/client/lib/notify'
import { useFiles } from '@tinycld/core/client/lib/use-files'
import { useEffect, useRef, useState } from 'react'
// The types of the events of this file: a public part that has it must bring them to a peer
import type {} from '../client/notify-events'
import schema from '../schema'
import { safeName } from '../shared/name'

/** The save of the file of a preview into a folder of drive, with its progress and its cancel. */
export function useSaveToDrive(file: FilePreviewSource, onSaved: () => void) {
    const { userId } = useFerrobase()
    const items = usePackage('drive').collection(schema.items)
    const { uploadFile } = useFiles()
    const running = useRef<AbortController | null>(null)
    // Null while the file downloads: only the upload tells how far it is
    const [percent, setPercent] = useState<number | null>(null)
    // Two fast presses come before the button is disabled
    const isStarted = useRef(false)
    const cancel = () => running.current?.abort()
    // The preview removes the dialog when it closes or shows another file
    useEffect(() => () => running.current?.abort(), [])

    const save = useMutation({
        mutationFn: async (parent: string | null) => {
            if (!userId) throw new Error('A save needs a signed-in user')
            const controller = new AbortController()
            running.current = controller
            setPercent(null)
            await withPreviewFile(file, controller, async (loaded, signal) => {
                const stored = await uploadFile(loaded, {
                    signal,
                    onProgress: (sent, total) => {
                        if (total > 0) setPercent(Math.round((sent / total) * 100))
                    },
                })
                signal.throwIfAborted()
                await items
                    .insert({
                        id: newId(),
                        name: safeName(file.displayName),
                        parent,
                        is_folder: false,
                        file: stored.id,
                        size: stored.size,
                        mime_type: stored.type,
                        owner: userId,
                    })
                    .when('settled')
            })
        },
        onSuccess: () => {
            notify.emit({
                event: 'drive.save_succeeded',
                title: 'Saved to Drive',
                body: file.displayName,
                data: { name: file.displayName },
            })
            onSaved()
        },
        onError: error => {
            if (isCancelled(error) || isSessionEnd(error)) return
            const reason = errorToString(error)
            log.warn('drive.save', 'a file of a preview was not saved', { error: reason })
            notify.emit({
                event: 'drive.save_failed',
                title: 'Could not save to Drive',
                body: reason,
                data: { reason },
            })
        },
        onSettled: () => {
            isStarted.current = false
        },
    })
    const start = (parent: string | null) => {
        if (isStarted.current) return
        isStarted.current = true
        save.mutate(parent)
    }
    return { save: start, isSaving: save.isPending, percent, cancel }
}
