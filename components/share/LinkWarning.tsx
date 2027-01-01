import { Dialog } from '@tinycld/core/client/ui/dialog'
import { useState } from 'react'
import { Text } from 'react-native'
import type { ShareGuard } from '../../hooks/use-share-guard'
import type { ShareLinks } from '../../hooks/use-share-links'
import { roleLabel } from '../../lib/share-roles'
import { LinkRow } from './LinkRow'

interface Props {
    guard: ShareGuard
    links: ShareLinks
    isFolder: boolean
}

/** The question before a share gets a lower role than an open link gives. */
export function LinkWarning({ guard, links, isFolder }: Props) {
    const [showsLinks, setShowsLinks] = useState(false)
    const close = () => {
        setShowsLinks(false)
        guard.cancel()
    }
    const save = () => {
        setShowsLinks(false)
        guard.save()
    }
    if (!guard.isHeld) return null
    const rows = (showsLinks ? links.open : []).map(link => (
        <LinkRow key={link.id} link={link} links={links} isFolder={isFolder} canChange />
    ))
    const title = guard.isUnknown ? 'The link can give more' : 'The link gives more'
    const saveLabel = guard.isUnknown || guard.link ? 'Save anyway' : 'Save'
    return (
        <Dialog isOpen onClose={close} title={title} testID="link-warning">
            <Dialog.Body>
                <WarningText isUnknown={guard.isUnknown} role={guard.link?.role} />
                {rows}
            </Dialog.Body>
            <Dialog.Footer>
                <Dialog.CancelButton onPress={close} />
                <LinkSettings isVisible={!guard.isUnknown} onPress={() => setShowsLinks(true)} />
                <Dialog.ActionButton label={saveLabel} onPress={save} />
            </Dialog.Footer>
        </Dialog>
    )
}

function LinkSettings({ isVisible, onPress }: { isVisible: boolean; onPress: () => void }) {
    if (!isVisible) return null
    return <Dialog.ActionButton label="Link settings" onPress={onPress} />
}

function WarningText({ isUnknown, role }: { isUnknown: boolean; role?: string }) {
    return <Text className="mb-3 text-sm text-foreground">{warningOf(isUnknown, role)}</Text>
}

function warningOf(isUnknown: boolean, role?: string) {
    if (isUnknown) return 'The links of this file did not load, so a link can still give more.'
    if (!role) return 'No link gives more than this share now.'
    return `The link still gives ${roleLabel(role)} to anybody who has it. Close the link or lower its role.`
}
