// Public: new files of drive

import { type Connection, newId } from '@ferrobase/client'
import { useFerrobase, usePackage } from '@ferrobase/client/react'
import type { PickedFile } from '@tinycld/core/client/file-viewer/picked-file'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useFiles } from '@tinycld/core/client/lib/use-files'
import type { Rpc } from '../ferrobase-rpc'
import schema from '../schema'
import { safeName } from '../shared/name'

export interface NewDocument {
    /** The stored type, of a kind that a package gave to the server */
    type: string
    name: string
    /** The folder, or nothing for My Files */
    parent?: string | null
}

/** The call alone, for a mutation that does more with the answer: one action, one error message. */
export function useNewDocumentCall() {
    const { connection: given } = useFerrobase()
    const connection = given as Connection<Rpc>
    return ({ type, name, parent }: NewDocument) =>
        connection.call('drive.newDocument', { type, name, parent: parent ?? undefined })
}

/** A new, empty document of a kind. The answer is a `MadeItem` (`shared/made-item`). */
export function useCreateDocument() {
    const call = useNewDocumentCall()
    return useMutation({ mutationFn: call })
}

export interface NewFile {
    file: PickedFile
    /** Without it, the name of the file */
    name?: string
    parent?: string | null
}

/** A new item with the bytes of a file of the device, or of a file that the app made. */
export function useCreateFile() {
    const { userId } = useFerrobase()
    const items = usePackage('drive').collection(schema.items)
    const { uploadFile } = useFiles()
    return useMutation({
        mutationFn: async ({ file, name, parent }: NewFile) => {
            if (!userId) throw new Error('A new file needs a signed-in user')
            const stored = await uploadFile(file.file)
            const item = newId()
            await items
                .insert({
                    id: item,
                    name: safeName(name ?? file.name),
                    parent: parent ?? null,
                    is_folder: false,
                    file: stored.id,
                    size: stored.size,
                    mime_type: stored.type,
                    owner: userId,
                })
                .when('settled')
            return { item }
        },
    })
}
