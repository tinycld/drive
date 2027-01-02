import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import {
    FormErrorSummary,
    TextAreaInput,
    TextInput,
    useController,
} from '@tinycld/core/client/ui/form'
import { Trash2 } from 'lucide-react-native'
import { Pressable, View } from 'react-native'
import type { InviteForm } from '../../hooks/use-invite-form'
import { PersonLine } from './PersonLine'
import { RoleMenu } from './RoleMenu'
import { Suggestions } from './Suggestions'

/** The field of people, those who wait to be added, and the words of the mail to those with no account. */
export function InviteSection({ invite, taken }: { invite: InviteForm; taken: Set<string> }) {
    const { control, formState } = invite.form
    const query = useController({ control, name: 'query' }).field
    const next = useController({ control, name: 'role' }).field
    const waiting = new Set([
        ...taken,
        ...invite.holders.keys(),
        ...invite.pending.map(person => person.email.toLowerCase()),
    ])
    return (
        <View>
            <FormErrorSummary
                errors={formState.errors}
                isEnabled={Boolean(formState.errors.root)}
            />
            <View className="flex-row items-start gap-2">
                <View className="flex-1">
                    <TextInput
                        control={control}
                        name="query"
                        testID="share-query"
                        accessibilityLabel="Add people by name or email"
                        placeholder="Add people by name or email"
                        autoCapitalize="none"
                        autoCorrect={false}
                        autoFocus
                        returnKeyType="done"
                        onSubmitEditing={invite.submit}
                    />
                </View>
                <RoleMenu
                    value={next.value}
                    label="Role of the next person"
                    onChange={next.onChange}
                />
            </View>
            <Suggestions text={query.value} taken={waiting} onPick={invite.add} />
            <PendingList invite={invite} />
        </View>
    )
}

function PendingList({ invite }: { invite: InviteForm }) {
    const color = useThemeColor('muted-foreground')
    if (invite.pending.length === 0) return null
    const rows = invite.pending.map((person, index) => (
        <PendingRow key={person.id} invite={invite} index={index}>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Do not add ${person.email}`}
                onPress={() => invite.drop(index)}
                className="p-1.5"
            >
                <Trash2 size={14} color={color} />
            </Pressable>
        </PendingRow>
    ))
    return (
        <View className="pb-3">
            {rows}
            <TextAreaInput
                control={invite.form.control}
                name="message"
                label="Message for those with no account (optional)"
            />
        </View>
    )
}

function PendingRow({
    invite,
    index,
    children,
}: {
    invite: InviteForm
    index: number
    children: React.ReactNode
}) {
    const person = useController({ control: invite.form.control, name: `pending.${index}` }).field
        .value
    if (!person) return null
    return (
        <PersonLine user={{ name: person.name, email: person.email }}>
            <RoleMenu
                value={person.role}
                label={`Role for ${person.email}`}
                onChange={role => invite.setRole(index, role)}
            />
            {children}
        </PersonLine>
    )
}
