import { HelpIcon } from '@tinycld/core/client/components/help/HelpIcon'
import { SectionCard } from '@tinycld/core/client/components/settings/SectionCard'
import { Switch } from '@tinycld/core/client/ui/switch'
import { ScrollView, Text, View } from 'react-native'
import { useAutoVersionsDefault } from '../hooks/use-auto-versions-default'

const LABEL = 'Automatically version documents'

const LINES = [
    'When this is on, Drive saves a version of a document after a pause in the edits. Each version is a full copy of the file, and counts against the storage of its owner.',
    'Drive thins the automatic versions with time: all of them for 7 days, then one for each day up to 90 days, then one for each week.',
    'Each document can turn this on or off for itself. A version that a person saves, an upload and a restore always make a version.',
]

export default function VersionsSettings() {
    const setting = useAutoVersionsDefault()
    const lines = LINES.map(line => (
        <Text key={line} className="text-sm text-muted-foreground">
            {line}
        </Text>
    ))
    return (
        <ScrollView contentContainerClassName="p-5">
            <SectionCard>
                <View className="flex-row items-center justify-between gap-4">
                    <View className="flex-1 flex-row items-center gap-2">
                        <Text className="text-base text-foreground">{LABEL}</Text>
                        <HelpIcon topic="drive:versions" />
                    </View>
                    <Switch
                        value={setting.isOn}
                        onValueChange={setting.setOn}
                        isDisabled={!setting.isReady}
                        accessibilityLabel={LABEL}
                    />
                </View>
                <View className="mt-3 gap-2">{lines}</View>
            </SectionCard>
        </ScrollView>
    )
}
