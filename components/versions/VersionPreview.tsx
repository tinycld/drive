import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { HtmlSurface } from '@tinycld/core/client/file-viewer/HtmlSurface'
import { errorToString } from '@tinycld/core/client/lib/errors'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { ScrollView, Text, View } from 'react-native'
import type { HistoryScreenState } from '../../hooks/use-history-screen'
import { useVersionCss } from '../../hooks/use-version-css'
import { useVersionHtml } from '../../hooks/use-version-html'

export function VersionPreview({ screen }: { screen: HistoryScreenState }) {
    if (!screen.isPreviewVisible) return null
    return (
        <View testID="drive-version-preview" className="min-w-0 flex-1">
            <PreviewBody screen={screen} />
        </View>
    )
}

function PreviewBody({ screen }: { screen: HistoryScreenState }) {
    const { shown, error, retry } = useVersionHtml(screen.plan)
    const { selected } = screen
    const css = useVersionCss(screen.mimeType)
    if (error) {
        return <Notice text={errorToString(error)} action="Try again" onPress={retry} />
    }
    if (!shown) return <LoadingState />
    if (shown.html === null) {
        const download = () => selected && screen.download(selected)
        return <Notice text={shown.reason} action="Download" onPress={download} />
    }
    return (
        <ScrollView className="flex-1">
            <HtmlSurface html={shown.html} css={css} ariaLabel={`Preview of ${screen.name}`} />
        </ScrollView>
    )
}

interface NoticeProps {
    text: string
    action: string
    onPress: () => void
}

function Notice({ text, action, onPress }: NoticeProps) {
    return (
        <View className="flex-1 items-center justify-center gap-3 p-5">
            <Text className="text-center text-sm text-muted-foreground">{text}</Text>
            <Button variant="outline" size="sm" onPress={onPress}>
                <ButtonText>{action}</ButtonText>
            </Button>
        </View>
    )
}
