import { usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { PreviewModal } from '@tinycld/core/client/file-viewer/PreviewModal'
import type { PickedFile } from '@tinycld/core/client/file-viewer/picked-file'
import { useToastStore } from '@tinycld/core/client/lib/stores/toast-store'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Switch } from '@tinycld/core/client/ui/switch'
import { CopyToFolderDialog } from '@tinycld/drive/client/CopyToFolderDialog'
import { useCopyItem } from '@tinycld/drive/client/copy-item'
import { useCreateDocument, useCreateFile } from '@tinycld/drive/client/create-item'
import { NoFilePanel } from '@tinycld/drive/client/NoFilePanel'
import { ShareDialog } from '@tinycld/drive/client/ShareDialog'
import { TemplatePickerDialog } from '@tinycld/drive/client/TemplatePickerDialog'
import { useAutoVersions } from '@tinycld/drive/client/use-auto-versions'
import { useFileActions } from '@tinycld/drive/client/use-file-actions'
import { useSaveVersion } from '@tinycld/drive/client/use-save-version'
import { VersionHistory } from '@tinycld/drive/client/VersionHistory'
import schema from '@tinycld/drive/schema'
import { fromTemplateName, toTemplateName } from '@tinycld/drive/shared/template-naming'
import { useParams } from 'one'
import { useState } from 'react'
import { Text, View } from 'react-native'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

const TYPE = 'application/x-drivestub'
const TEMPLATE = '.tmpl.stub'

/** The editor of a package that uses each public part of drive. */
export default function DriveStubPage() {
    // `?item=` opens a file that exists
    const { item } = useParams<{ item?: string }>()
    const [itemId, setItemId] = useState<string | null>(item ?? null)
    const [isPicking, setPicking] = useState(false)
    const copy = useCopyItem()
    const fromTemplate = (template: { id: string; name: string }) => {
        const name = fromTemplateName(template.name, TEMPLATE)
        copy.mutate(
            { item: template.id, name, parent: null },
            {
                onSuccess: made => {
                    setPicking(false)
                    setItemId(made.item)
                },
            }
        )
    }
    return (
        <View className="flex-1 bg-background">
            <Empty isVisible={itemId === null} onOpen={setItemId} />
            <Document itemId={itemId} onOpen={setItemId} onPick={() => setPicking(true)} />
            <TemplatePickerDialog
                isOpen={isPicking}
                extension={TEMPLATE}
                type={TYPE}
                onPick={fromTemplate}
                onClose={() => setPicking(false)}
                isPending={copy.isPending}
            />
        </View>
    )
}

function Empty({ isVisible, onOpen }: { isVisible: boolean; onOpen: (itemId: string) => void }) {
    const create = useCreateDocument()
    const upload = useCreateFile()
    if (!isVisible) return null
    const createNew = () =>
        create.mutate(
            { type: TYPE, name: 'Untitled.stub' },
            { onSuccess: made => onOpen(made.item) }
        )
    const take = ([file]: PickedFile[]) => {
        if (file) upload.mutate({ file }, { onSuccess: made => onOpen(made.item) })
    }
    return (
        <NoFilePanel
            headline="A fresh stub."
            sublabel="for tests"
            newLabel="New stub document"
            uploadHint=".txt"
            mimeTypes={['text/plain']}
            onCreateNew={createNew}
            onUpload={take}
        />
    )
}

interface DocumentProps {
    itemId: string | null
    onOpen: (itemId: string) => void
    onPick: () => void
}

function Document({ itemId, ...props }: DocumentProps) {
    if (itemId === null) return null
    return <Editor key={itemId} itemId={itemId} {...props} />
}

function Editor({ itemId, onOpen, onPick }: DocumentProps & { itemId: string }) {
    const items = usePackage('drive').collection(schema.items)
    const { data } = useLiveQuery({
        queryKey: ['drivestub-document', itemId],
        query: q =>
            q
                .from({ item: items })
                .where(({ item }) => eq(item.id, itemId))
                .findOne(),
    })
    const name = data?.name ?? ''
    const [isTrashed, setTrashed] = useState(false)
    const { rename, makeCopy, exportAsTemplate, moveToTrash, openDetails } = useFileActions(
        itemId,
        { onTrashed: () => setTrashed(true) }
    )
    const auto = useAutoVersions(itemId)
    const save = useSaveVersion()
    const [isSharing, setSharing] = useState(false)
    const saveVersion = () =>
        save.mutate(
            { itemId },
            {
                onSuccess: () =>
                    useToastStore
                        .getState()
                        .addToast({ title: 'Version saved', variant: 'success', duration: 10_000 }),
            }
        )
    return (
        <View className="flex-1">
            <View className="flex-row flex-wrap items-center gap-2 p-2">
                <Text testID="stub-document" className="text-foreground">
                    {name}
                </Text>
                <Action label="Share document" onPress={() => setSharing(true)} />
                <Action label="Save version" onPress={saveVersion} />
                <Switch
                    value={auto.isOn}
                    onValueChange={auto.toggle}
                    isDisabled={!auto.canChange}
                    accessibilityLabel="Automatic versions"
                />
                <Action
                    label="Make a copy"
                    onPress={makeCopy && (() => makeCopy(`Copy of ${name}`))}
                />
                <Action
                    label="Export as template"
                    onPress={
                        exportAsTemplate && (() => exportAsTemplate(toTemplateName(name, TEMPLATE)))
                    }
                />
                <Action label="From template" onPress={onPick} />
                <Action
                    label="Rename document"
                    onPress={rename && (() => rename('renamed.stub'))}
                />
                <Action label="Trash document" onPress={moveToTrash} />
                <Action label="Open details" onPress={openDetails} />
                <Attachment file={data?.file} type={data?.mime_type} size={data?.size} />
            </View>
            <Trashed isVisible={isTrashed} />
            <VersionHistory itemId={itemId} />
            <ShareDialog itemId={itemId} isOpen={isSharing} onClose={() => setSharing(false)} />
            <CopyToFolderDialog itemId={itemId} onCopied={onOpen} />
        </View>
    )
}

// A preview of a file that is of no item of drive, as that of a mail attachment
function Attachment({
    file,
    type,
    size,
}: {
    file?: string | null
    type?: string | null
    size?: number
}) {
    const [isOpen, setOpen] = useState(false)
    if (!file) return null
    const source = {
        fileId: file,
        displayName: 'attached.txt',
        mimeType: type ?? '',
        size: size ?? 0,
    }
    return (
        <>
            <Action label="Preview attachment" onPress={() => setOpen(true)} />
            <PreviewModal isVisible={isOpen} source={source} onClose={() => setOpen(false)} />
        </>
    )
}

function Trashed({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return <Text className="p-2 text-foreground">The page left the file.</Text>
}

// With no right, there is no button
function Action({ label, onPress }: { label: string; onPress?: () => void }) {
    if (!onPress) return null
    return (
        <Button variant="outline" size="sm" onPress={onPress}>
            <ButtonText>{label}</ButtonText>
        </Button>
    )
}
