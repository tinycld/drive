import { Text, View } from 'react-native'
import { usePerson } from '../../hooks/use-person'
import type { VersionEditor } from '../../shared/retention'

const MOST_NAMES = 3

/** The names of the people of a version. A guest of a link has a name and no account. */
export function EditorNames({ editors }: { editors: readonly VersionEditor[] }) {
    const shown = editors.slice(0, MOST_NAMES)
    const names = shown.map((editor, index) => (
        <EditorName
            key={editor.user ?? editor.name}
            editor={editor}
            after={index < shown.length - 1 ? ',' : ''}
        />
    ))
    return (
        <View className="flex-row flex-wrap gap-1">
            {names}
            <More count={editors.length - shown.length} />
        </View>
    )
}

function EditorName({ editor, after }: { editor: VersionEditor; after: string }) {
    const person = usePerson(editor.user ?? '')
    return (
        <Text className="text-xs text-muted-foreground">
            {editor.name || person?.name || 'Someone'}
            {after}
        </Text>
    )
}

function More({ count }: { count: number }) {
    if (count <= 0) return null
    return <Text className="text-xs text-muted-foreground">+{count}</Text>
}
