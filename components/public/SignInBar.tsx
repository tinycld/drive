// Below the file of a commentor or editor link: the offer of the sign-in by code, and its result

import { useQueryClient } from '@tanstack/react-query'
import { ContentHeading } from '@tinycld/core/client/components/ContentHeading'
import { useShareSession } from '@tinycld/core/client/lib/share-session'
import { useSafeAreaPadding } from '@tinycld/core/client/lib/use-safe-area'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { type ReactNode, useState } from 'react'
import { Text, View } from 'react-native'
import { accountOf, type LinkVisitor } from '../../hooks/use-link-visitor'
import { SHARE_API } from '../../lib/share-api'
import { type CodeRole, offeredRole, offerText, signedInText } from '../../lib/share-sign-in'
import { SignInDialog } from './SignInDialog'

interface SignInBarProps {
    token: string
    link: LinkVisitor
}

export function SignInBar({ token, link }: SignInBarProps) {
    const { session, request, signInByLink } = useShareSession({
        address: `${SHARE_API}/open`,
        token,
    })
    const [isOpen, setOpen] = useState(false)
    const queryClient = useQueryClient()
    const account = accountOf(link)
    const ownRole = 'role' in link.visitor ? link.visitor.role : null
    const linkRole = session?.role ?? 'viewer'
    const offered = offeredRole(linkRole, account, ownRole)
    const signedIn = () => {
        setOpen(false)
        link.noteSignIn()
    }
    // The link can have another role, or be gone, since the page read it
    const close = () => {
        setOpen(false)
        void queryClient.invalidateQueries({ queryKey: ['drive.share', token] })
    }
    const done = link.hasSignedIn && account?.email ? { email: account.email } : null
    return (
        <>
            <OfferRow role={offered} isSignedIn={done !== null} onPress={() => setOpen(true)} />
            <SignedInRow
                text={
                    done && signedInText(done.email, linkRole === 'editor' ? 'editor' : 'commentor')
                }
            />
            <OpenDialog
                isOpen={isOpen}
                access={{ request, signInByLink }}
                onClose={close}
                onSignedIn={signedIn}
            />
        </>
    )
}

function OpenDialog({
    isOpen,
    ...props
}: { isOpen: boolean } & Parameters<typeof SignInDialog>[0]) {
    if (!isOpen) return null
    return <SignInDialog {...props} />
}

function Bar({ children }: { children: ReactNode }) {
    const { paddingTop: _, ...padding } = useSafeAreaPadding({ horizontal: 16, bottom: 8 })
    return (
        <View
            className="flex-row flex-wrap items-center gap-3 border-t border-border bg-surface-secondary pt-2"
            style={padding}
        >
            {children}
        </View>
    )
}

interface OfferRowProps {
    role: CodeRole | null
    isSignedIn: boolean
    onPress: () => void
}

function OfferRow({ role, isSignedIn, onPress }: OfferRowProps) {
    // After a sign-in the other row says what the visitor has
    if (role === null || isSignedIn) return null
    return (
        <Bar>
            <Text className="flex-1 text-sm text-foreground">{offerText(role)}</Text>
            <Button className="min-h-11" onPress={onPress}>
                <ButtonText>Sign in with your email</ButtonText>
            </Button>
        </Bar>
    )
}

/** It takes the focus: the dialog is gone, and so is the button that opened it. */
function SignedInRow({ text }: { text: string | null }) {
    if (text === null) return null
    return (
        <Bar>
            <ContentHeading aria-level={2} className="min-h-11 flex-1 text-sm text-foreground">
                {text}
            </ContentHeading>
        </Bar>
    )
}
