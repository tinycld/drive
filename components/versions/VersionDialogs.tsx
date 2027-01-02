import { ConfirmDialog } from '@tinycld/core/client/ui/ConfirmDialog'
import { PromptDialog } from '@tinycld/core/client/ui/PromptDialog'
import type { HistoryScreenState } from '../../hooks/use-history-screen'
import { LABEL_CHARS } from '../../shared/limits'

export function VersionDialogs({ screen }: { screen: HistoryScreenState }) {
    const close = () => screen.ask(null)
    return (
        <>
            <ConfirmDialog
                isOpen={screen.asked === 'restore'}
                onClose={close}
                onConfirm={screen.restore}
                title="Restore this version?"
                message="The content of now is kept in the version history."
                confirmLabel="Restore"
            />
            <PromptDialog
                isOpen={screen.asked === 'rename'}
                onClose={close}
                onSubmit={screen.rename}
                title="Rename version"
                description="A version with a name is kept for good. Leave it empty to remove the name."
                placeholder="Version name"
                defaultValue={screen.selected?.label ?? ''}
                confirmLabel="Save"
                maxLength={LABEL_CHARS}
                required={false}
            />
        </>
    )
}
