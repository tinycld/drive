import { Avatar, type AvatarUser } from '@tinycld/core/client/components/Avatar'
import type { ReactNode } from 'react'
import { Text, View } from 'react-native'

interface Props {
    user: AvatarUser
    /** The words after the name, such as "(you)". */
    note?: string
    testID?: string
    children?: ReactNode
}

/** A person in the dialog: the avatar, the name, the address and what can be done. */
export function PersonLine({ user, note, testID, children }: Props) {
    const name = user.name || user.email || ''
    return (
        <View className="flex-row items-center gap-3 py-1.5" testID={testID}>
            <Avatar user={user} size={36} />
            <View className="min-w-0 flex-1 gap-px">
                <Text numberOfLines={1} className="text-[13px] font-medium text-foreground">
                    {note ? `${name} ${note}` : name}
                </Text>
                <Text numberOfLines={1} className="text-xs text-muted-foreground">
                    {user.email}
                </Text>
            </View>
            {children}
        </View>
    )
}
