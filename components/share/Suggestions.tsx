import { Avatar, type AvatarUser } from '@tinycld/core/client/components/Avatar'
import { ContactSuggestions } from '@tinycld/core/client/components/ContactSuggestions'
import { usePersons } from '@tinycld/core/client/lib/use-persons'
import { Pressable, Text, View } from 'react-native'
import { isAddress } from '../../lib/invite-form'

const AT_MOST = 8

interface Props {
    text: string
    /** The ids and the addresses, in lower case, of those who have access or wait to get it. */
    taken: ReadonlySet<string>
    onPick: (email: string, name: string) => void
}

/** Members, then the contacts of the package that keeps them, then the typed address itself. */
export function Suggestions({ text, taken, onPick }: Props) {
    const typed = text.trim()
    const { persons } = usePersons()
    if (typed === '') return null
    const needle = typed.toLowerCase()
    const fits = (person: { name: string; email: string }) =>
        `${person.name} ${person.email}`.toLowerCase().includes(needle)
    const isTaken = (email: string) => taken.has(email.toLowerCase())
    // An invitation goes to an address, so a person with none is not offered
    const members = persons
        .flatMap(({ id, name, email }) => (email ? [{ id, name, email }] : []))
        .filter(person => !taken.has(person.id) && !isTaken(person.email) && fits(person))
    const known = new Set(members.map(person => person.email))
    return (
        <ContactSuggestions text={typed}>
            {contacts => {
                const others = contacts.filter(c => !known.has(c.email) && !isTaken(c.email))
                const found: AvatarUser[] = [...members, ...others].slice(0, AT_MOST)
                const isNew =
                    isAddress(typed) &&
                    !isTaken(typed) &&
                    !found.some(user => user.email?.toLowerCase() === needle)
                const all = isNew ? [...found, { name: '', email: typed }] : found
                return <SuggestionList found={all} onPick={onPick} />
            }}
        </ContactSuggestions>
    )
}

function SuggestionList({ found, onPick }: { found: AvatarUser[]; onPick: Props['onPick'] }) {
    if (found.length === 0) return null
    const rows = found.map(user => (
        <Pressable
            key={user.email}
            accessibilityRole="button"
            accessibilityLabel={`Add ${user.email}`}
            onPress={() => onPick(user.email ?? '', user.name)}
            className="flex-row items-center gap-2 px-3 py-2.5"
        >
            <Avatar user={user} size={40} />
            <View className="min-w-0 flex-1 gap-0.5">
                <Text className="text-[13px] font-medium text-foreground">
                    {user.name || user.email}
                </Text>
                <Text className="text-xs text-muted-foreground">{user.email}</Text>
            </View>
        </Pressable>
    ))
    return (
        <View className="mb-3 overflow-hidden rounded-xl border border-border bg-background">
            {rows}
        </View>
    )
}
