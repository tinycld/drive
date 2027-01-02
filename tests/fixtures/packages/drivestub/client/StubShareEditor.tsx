import type { EditorMount } from '@tinycld/core/shared/lib/editor/editor-mount-types'
import { Text, View } from 'react-native'

/** It shows what the page of the link gives an editor. */
export default function StubShareEditor({ mount }: { mount: EditorMount }) {
    return (
        <View testID="stub-share-editor" className="flex-1 items-center justify-center">
            <Text className="text-foreground">{mount.itemName}</Text>
            <Text className="text-foreground">Role: {mount.role}</Text>
            <Text className="text-foreground">As: {mount.identity.kind}</Text>
            <Text testID="stub-share-name" className="text-foreground">
                {mount.identity.displayName}
            </Text>
        </View>
    )
}
