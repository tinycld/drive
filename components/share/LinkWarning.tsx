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
    return (
        <Dialog isOpen onClose={close} title="The link gives more" testID="link-warning">
            <Dialog.Body>
                <WarningText role={guard.link?.role} />
                {rows}
            </Dialog.Body>
            <Dialog.Footer>
                <Dialog.CancelButton onPress={close} />
                <Dialog.ActionButton label="Link settings" onPress={() => setShowsLinks(true)} />
                <Dialog.ActionButton label={guard.link ? 'Save anyway' : 'Save'} onPress={save} />
            </Dialog.Footer>
        </Dialog>
    )
}

function WarningText({ role }: { role?: string }) {
    const text = role
        ? `The link still gives ${roleLabel(role)} to anybody who has it. Close the link or lower its role.`
        : 'No link gives more than this share now.'
    return <Text className="mb-3 text-sm text-foreground">{text}</Text>
}
