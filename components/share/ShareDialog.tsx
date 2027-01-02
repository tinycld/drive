import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { GroupShareSection } from '@tinycld/core/client/components/groups/GroupShareSection'
import { HelpIcon } from '@tinycld/core/client/components/help/HelpIcon'
import { useGroupGrants } from '@tinycld/core/client/lib/groups/use-group-grants'
import { useCurrentRole } from '@tinycld/core/client/lib/use-current-role'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Dialog } from '@tinycld/core/client/ui/dialog'
import { Text, View } from 'react-native'
import { useDriveRights } from '../../hooks/use-drive-rights'
import { useHolders } from '../../hooks/use-holders'
import { useInviteForm } from '../../hooks/use-invite-form'
import { useShareGuard } from '../../hooks/use-share-guard'
import { type ShareLinks, useShareLinks } from '../../hooks/use-share-links'
import { useShares } from '../../hooks/use-shares'
import type { ActionItem } from '../../lib/action-item'
import { ROLE_OPTIONS } from '../../lib/share-roles'
import schema from '../../schema'
import { InviteSection } from './InviteSection'
import { LinkSection } from './LinkSection'
import { LinkWarning } from './LinkWarning'
import { PeopleList } from './PeopleList'

/** What the user can do with the shares: only the owner of the item makes shares and links. */
function useShareRights(item: ActionItem) {
    const { userId } = useFerrobase()
    const { role } = useCurrentRole()
    const { canMake: canWrite } = useDriveRights(null)
    const isOwn = item.ownerId === userId
    return {
        userId: userId ?? '',
        isOwn,
        canAdd: canWrite && isOwn && role !== 'guest',
        /** The owner of the folder above changes and ends a share, and sees no link. */
        canManage: canWrite && role !== 'guest',
    }
}

export function ShareDialog({ item, onClose }: { item: ActionItem; onClose: () => void }) {
    const rights = useShareRights(item)
    const shares = useShares(item.id)
    const links = useShareLinks(item.id)
    const guard = useShareGuard(shares, links)
    const taken = new Set([item.ownerId, ...shares.people.map(person => person.user)])
    const invite = useInviteForm(item.id, useHolders(taken), onClose)
    const collection = usePackage('drive').collection(schema.shares)
    const groups = useGroupGrants({
        collection,
        roles: ROLE_OPTIONS,
        queryKey: [item.id],
        isForResource: grant => eq(grant.item, item.id),
        buildRow: grant => ({ ...grant, item: item.id }),
    })
    // "Done" sends the people that wait. With none, it only closes
    const done = rights.canAdd ? invite.submit : onClose

    return (
        <>
            <Dialog
                isOpen
                onClose={onClose}
                title={`Share \u201C${item.name}\u201D`}
                size="lg"
                testID="share-dialog"
            >
                <Dialog.Body>
                    <Invite isVisible={rights.canAdd} invite={invite} taken={taken} />
                    <Text
                        accessibilityRole="header"
                        className="mb-3 text-base font-semibold text-foreground"
                    >
                        People with access
                    </Text>
                    <PeopleList
                        shares={shares}
                        ownerId={item.ownerId}
                        userId={rights.userId}
                        canManage={rights.canManage}
                        onChange={guard.change}
                    />
                    <GroupShareSection
                        {...groups}
                        roles={ROLE_OPTIONS}
                        canManage={rights.canManage}
                        canAdd={rights.canAdd}
                    />
                    <View className="h-4" />
                    <Links
                        isVisible={rights.isOwn}
                        links={links}
                        isFolder={item.isFolder}
                        canChange={rights.canAdd}
                    />
                </Dialog.Body>
                <Dialog.Footer>
                    <View className="flex-1 flex-row items-center gap-2">
                        <CopyLink isVisible={rights.isOwn} links={links} canMake={rights.canAdd} />
                        <HelpIcon topic="drive:sharing" size={20} />
                    </View>
                    <Dialog.ActionButton
                        label={invite.isSaving ? 'Saving...' : 'Done'}
                        onPress={done}
                        isDisabled={invite.isSaving}
                    />
                </Dialog.Footer>
            </Dialog>
            <LinkWarning guard={guard} links={links} isFolder={item.isFolder} />
        </>
    )
}

function Invite({
    isVisible,
    ...props
}: {
    isVisible: boolean
    invite: ReturnType<typeof useInviteForm>
    taken: Set<string>
}) {
    if (!isVisible) return null
    return <InviteSection {...props} />
}

function Links({
    isVisible,
    ...props
}: {
    isVisible: boolean
    links: ShareLinks
    isFolder: boolean
    canChange: boolean
}) {
    if (!isVisible) return null
    return <LinkSection {...props} />
}

/** Copies the address of a link, and makes one when there is none. */
function CopyLink({
    isVisible,
    links,
    canMake,
}: {
    isVisible: boolean
    links: ShareLinks
    canMake: boolean
}) {
    const first = links.open[0]
    if (!isVisible || (!first && !canMake)) return null
    const isCopied = links.copied !== null
    return (
        <Button
            variant="outline"
            size="sm"
            isDisabled={!links.isReady || links.isMaking}
            onPress={() => (first ? links.copy(first.token) : links.make(true))}
        >
            <ButtonText>{isCopied ? 'Copied!' : 'Copy link'}</ButtonText>
        </Button>
    )
}
