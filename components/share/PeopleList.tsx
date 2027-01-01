import { usePackage } from '@ferrobase/client/react'
import { useGroupSummary } from '@tinycld/core/client/lib/groups/use-group-summary'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { useRecord } from '@tinycld/core/client/lib/use-record'
import { Trash2 } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import { usePerson } from '../../hooks/use-person'
import type { useShares } from '../../hooks/use-shares'
import schema from '../../schema'
import type { ShareRole } from '../../shared/roles'
import { PersonLine } from './PersonLine'
import { RoleMenu } from './RoleMenu'

type Shares = ReturnType<typeof useShares>
type Person = Shares['people'][number]
type Inherited = Shares['inherited'][number]

interface Props {
    shares: Shares
    ownerId: string
    userId: string
    /** The user can change and end the shares of the item. */
    canManage: boolean
    onChange: (person: Person, role: ShareRole | null) => void
}

export function PeopleList({ shares, ownerId, userId, canManage, onChange }: Props) {
    const people = shares.people.map(person => (
        <ShareRow key={person.id} person={person} canManage={canManage} onChange={onChange} />
    ))
    const inherited = shares.inherited.map(row => <InheritedRow key={row.id} row={row} />)
    return (
        <View>
            <OwnerRow ownerId={ownerId} userId={userId} />
            {people}
            {inherited}
            <LoadError isVisible={shares.isError} />
        </View>
    )
}

function LoadError({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return <Text className="text-sm text-muted-foreground">Who has access did not load.</Text>
}

function OwnerRow({ ownerId, userId }: { ownerId: string; userId: string }) {
    const owner = usePerson(ownerId)
    if (!owner) return null
    return (
        <PersonLine user={owner} note={ownerId === userId ? '(you)' : undefined}>
            <Text className="text-xs text-muted-foreground">Owner</Text>
        </PersonLine>
    )
}

function ShareRow({
    person,
    canManage,
    onChange,
}: {
    person: Person
    canManage: boolean
    onChange: Props['onChange']
}) {
    const user = usePerson(person.user)
    if (!user) return null
    return (
        <PersonLine user={user} testID={`share-row-${user.email}`}>
            <Applying isVisible={person.isApplying} />
            <RoleControl
                person={person}
                email={user.email ?? user.name}
                canManage={canManage}
                onChange={onChange}
            />
        </PersonLine>
    )
}

// The share did not reach all items below its item yet
function Applying({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return <Text className="text-xs text-muted-foreground">Applying…</Text>
}

interface RoleControlProps {
    person: Person
    email: string
    canManage: boolean
    onChange: Props['onChange']
}

function RoleControl({ person, email, canManage, onChange }: RoleControlProps) {
    const color = useThemeColor('muted-foreground')
    if (!canManage) {
        return <Text className="text-xs capitalize text-muted-foreground">{person.role}</Text>
    }
    return (
        <>
            <RoleMenu
                value={person.role}
                label={`Change role of ${email}`}
                onChange={role => onChange(person, role)}
            />
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${email}'s access`}
                onPress={() => onChange(person, null)}
                className="p-1.5"
            >
                <Trash2 size={14} color={color} />
            </Pressable>
        </>
    )
}

/** Access from a folder above: it is changed there. */
function InheritedRow({ row }: { row: Inherited }) {
    const shares = usePackage('drive').collection(schema.shares)
    const items = usePackage('drive').collection(schema.items)
    const { record: share } = useRecord(shares, row.share)
    const { record: folder } = useRecord(items, share?.item)
    const from = folder ? `From ${folder.name}` : 'From a folder above'
    if (row.group) return <InheritedGroup groupId={row.group} from={from} />
    return <InheritedPerson userId={row.user ?? ''} from={from} />
}

function InheritedPerson({ userId, from }: { userId: string; from: string }) {
    const user = usePerson(userId)
    if (!user) return null
    return (
        <PersonLine user={user} testID={`share-row-${user.email}`}>
            <Text className="text-xs text-muted-foreground">{from}</Text>
        </PersonLine>
    )
}

function InheritedGroup({ groupId, from }: { groupId: string; from: string }) {
    const { name } = useGroupSummary(groupId)
    return (
        <View className="flex-row items-center justify-between py-1.5">
            <Text className="text-[13px] font-medium text-foreground">{name || 'A group'}</Text>
            <Text className="text-xs text-muted-foreground">{from}</Text>
        </View>
    )
}
