// The page of the link of a file with no content yet: its name, and nothing to download

import { DocumentTitle } from '@tinycld/core/client/components/DocumentTitle'
import { useSafeAreaPadding } from '@tinycld/core/client/lib/use-safe-area'
import { Text, View } from 'react-native'
import type { SharedDocument } from '../../lib/share-api'
import { NO_CONTENT } from '../../lib/share-texts'

export function SharedEmptyFile({ document }: { document: SharedDocument }) {
    const { paddingBottom: _, ...padding } = useSafeAreaPadding({ horizontal: 16, top: 8 })
    return (
        <View className="flex-1 bg-background">
            <DocumentTitle title={document.name} includeOrg={false} />
            <View className="border-b border-border pb-2" style={padding}>
                <View className="min-h-11 justify-center">
                    <Text
                        role="heading"
                        aria-level={1}
                        numberOfLines={1}
                        className="text-base font-semibold text-foreground"
                    >
                        {document.name}
                    </Text>
                    <SharedFrom name={document.orgName} />
                </View>
            </View>
            <View className="flex-1 items-center justify-center p-6">
                <Text className="text-center text-muted-foreground">{NO_CONTENT}</Text>
            </View>
        </View>
    )
}

function SharedFrom({ name }: { name?: string }) {
    if (!name) return null
    return (
        <Text numberOfLines={1} className="text-xs text-muted-foreground">
            Shared from {name}
        </Text>
    )
}
