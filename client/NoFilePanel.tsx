// Public: the page of an editor with no file: a new one, a template, an upload, or a file of drive

import type { PickedFile } from '@tinycld/core/client/file-viewer/picked-file'
import { usePickFiles } from '@tinycld/core/client/file-viewer/use-pick-files'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import {
    ChevronRight,
    Clock,
    FolderOpen,
    LayoutTemplate,
    type LucideIcon,
    Plus,
    Upload,
} from 'lucide-react-native'
import type { Href } from 'one'
import { Pressable, Text, View } from 'react-native'
import { sectionHref } from '../lib/drive-hrefs'
import { showUploadFailure } from '../lib/upload-failure'

interface Props {
    /** Such as "A fresh sheet." */
    headline: string
    sublabel: string
    /** Such as "New sheet" */
    newLabel: string
    /** Such as ".xlsx, .csv" */
    uploadHint: string
    /** The MIME types of the files that the editor takes. A native picker takes no extension */
    mimeTypes: string[]
    onCreateNew: () => void
    onUpload: (files: PickedFile[]) => void
    /** One more row, which opens the templates of the package */
    template?: { label: string; onPress: () => void }
    isPending?: boolean
}

export function NoFilePanel({
    headline,
    sublabel,
    newLabel,
    uploadHint,
    mimeTypes,
    onCreateNew,
    onUpload,
    template,
    isPending = false,
}: Props) {
    const { pickFiles } = usePickFiles()
    const upload = () => {
        pickFiles({ multiple: true, mimeTypes })
            .then(files => {
                if (files.length > 0) onUpload(files)
            })
            .catch(error => showUploadFailure('The files could not be added', error))
    }
    return (
        <View className="flex-1 items-center justify-center gap-8 bg-background px-5 py-12">
            <View className="items-center gap-3">
                <Text
                    accessibilityRole="header"
                    aria-level={1}
                    className="text-center text-4xl font-light text-foreground"
                >
                    {headline}
                </Text>
                <Text className="text-sm uppercase tracking-widest text-muted-foreground">
                    {sublabel}
                </Text>
            </View>
            <View className="w-full max-w-md overflow-hidden rounded-2xl border border-border">
                <PanelRow
                    icon={Plus}
                    label={newLabel}
                    hint="Start blank"
                    onPress={onCreateNew}
                    isDisabled={isPending}
                />
                <TemplateRow template={template} isDisabled={isPending} />
                <PanelRow
                    icon={Upload}
                    label="Upload files"
                    hint={uploadHint}
                    onPress={upload}
                    isDisabled={isPending}
                />
                <PanelRow
                    icon={Clock}
                    label="Recent files"
                    hint="Continue where you stopped"
                    onPress={() => openPage(sectionHref('recent') as Href)}
                />
                <PanelRow
                    icon={FolderOpen}
                    label="All files"
                    hint="Look at all of them"
                    onPress={() => openPage(sectionHref('files') as Href)}
                />
            </View>
        </View>
    )
}

function TemplateRow({
    template,
    isDisabled,
}: {
    template: Props['template']
    isDisabled: boolean
}) {
    if (!template) return null
    return (
        <PanelRow
            icon={LayoutTemplate}
            label={template.label}
            hint="Pick a starter"
            onPress={template.onPress}
            isDisabled={isDisabled}
        />
    )
}

function PanelRow({
    icon: Icon,
    label,
    hint,
    onPress,
    isDisabled = false,
}: {
    icon: LucideIcon
    label: string
    hint: string
    onPress: () => void
    isDisabled?: boolean
}) {
    const color = useThemeColor('foreground')
    const muted = useThemeColor('muted-foreground')
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={onPress}
            disabled={isDisabled}
            className="flex-row items-center gap-3 border-b border-border px-4 py-3 hover:bg-surface-secondary active:bg-surface-secondary disabled:opacity-50"
        >
            <Icon size={20} color={color} />
            <View className="min-w-0 flex-1">
                <Text className="text-base font-medium text-foreground">{label}</Text>
                <Text className="text-xs text-muted-foreground" numberOfLines={1}>
                    {hint}
                </Text>
            </View>
            <ChevronRight size={18} color={muted} />
        </Pressable>
    )
}
