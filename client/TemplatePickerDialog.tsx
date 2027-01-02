// Public: the choice of a template

import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Dialog } from '@tinycld/core/client/ui/dialog'
import { FileText } from 'lucide-react-native'
import { Pressable, Text } from 'react-native'
import { type TemplateExtension, templateDisplayName } from '../shared/template-naming'
import { useTemplates } from './use-templates'

interface Props {
    isOpen: boolean
    extension: TemplateExtension
    /** The stored type of the documents */
    type: string
    /** The caller copies the file into a new document */
    onPick: (template: { id: string; name: string }) => void
    onClose: () => void
    title?: string
    /** While the copy runs, so that two presses do not make two documents */
    isPending?: boolean
}

export function TemplatePickerDialog(props: Props) {
    // With no dialog, no query
    if (!props.isOpen) return null
    return <Picker {...props} />
}

function Picker({
    extension,
    type,
    onPick,
    onClose,
    title = 'New from template',
    isPending = false,
}: Props) {
    const { templates, isCut, isLoading, isError } = useTemplates({ extension, type })
    const color = useThemeColor('muted-foreground')
    const rows = templates.map(template => {
        const label = templateDisplayName(template.name, extension)
        return (
            <Pressable
                key={template.id}
                accessibilityRole="button"
                accessibilityLabel={`Create from template: ${label}`}
                disabled={isPending}
                onPress={() => onPick(template)}
                className="flex-row items-center gap-3 rounded-md px-3 py-2.5 hover:bg-surface-secondary active:bg-surface-secondary"
            >
                <FileText size={16} color={color} />
                <Text className="flex-1 text-sm text-foreground" numberOfLines={1}>
                    {label}
                </Text>
                <Text className="text-xs text-muted-foreground">
                    {template.isOwn ? 'Mine' : 'Organization'}
                </Text>
            </Pressable>
        )
    })
    return (
        // No way out while the copy runs: the file opens at its end
        <Dialog isOpen onClose={isPending ? keepOpen : onClose} title={title} size="md">
            <Dialog.Body>
                <Notice text={noticeOf(isLoading, isError, templates.length)} />
                {rows}
                <Notice text={isCut ? 'Showing the first 9,500 templates.' : null} />
            </Dialog.Body>
            <Footer isVisible={!isPending} onClose={onClose} />
        </Dialog>
    )
}

const keepOpen = () => {}

function Footer({ isVisible, onClose }: { isVisible: boolean; onClose: () => void }) {
    if (!isVisible) return null
    return (
        <Dialog.Footer>
            <Dialog.CancelButton onPress={onClose} />
        </Dialog.Footer>
    )
}

function noticeOf(isLoading: boolean, isError: boolean, count: number) {
    if (isError) return 'The templates did not load.'
    if (isLoading) return 'Loading…'
    return count === 0 ? `There is no template yet.` : null
}

function Notice({ text }: { text: string | null }) {
    if (!text) return null
    return <Text className="px-3 py-2 text-sm text-muted-foreground">{text}</Text>
}
