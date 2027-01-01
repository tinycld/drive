import { uploadFileToPickedFile } from '@tinycld/core/client/file-viewer/picked-file'
import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { useTreeDrop } from '../../hooks/use-tree-drop'
import { useUploads } from '../../hooks/use-uploads'

interface Props {
    folder: string | null
    isEnabled: boolean
    children: ReactNode
}

/** The place where a drop of files and folders uploads into `folder`. */
export function TreeDropZone({ folder, isEnabled, children }: Props) {
    const { add, addTree } = useUploads(folder)
    const { isDragging, dropRef } = useTreeDrop({
        isEnabled,
        onDrop: ({ files, tree }) => {
            if (tree) void addTree(tree)
            else if (files.length > 0) add(files.map(uploadFileToPickedFile))
        },
    })
    return (
        <View ref={dropRef} testID="drive-drop-zone" className="relative min-h-0 flex-1">
            {children}
            <DropOverlay isVisible={isDragging} />
        </View>
    )
}

function DropOverlay({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <View
            aria-hidden
            pointerEvents="none"
            className="absolute inset-0 z-50 items-center justify-center rounded-xl border-2 border-dashed border-primary bg-accent p-4"
        >
            <Text className="text-center text-xl font-semibold text-accent-foreground">
                Drop files to upload
            </Text>
        </View>
    )
}
