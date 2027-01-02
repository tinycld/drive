// Below the file of a link: the offer of the sign-in by code, and the line of a signed-in guest

import { ContentHeading } from '@tinycld/core/client/components/ContentHeading'
import { PressableLink } from '@tinycld/core/client/components/PressableLink'
import { useSafeAreaPadding } from '@tinycld/core/client/lib/use-safe-area'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { useSignInBar } from '../../hooks/use-sign-in-bar'
import { SignInDialog } from './SignInDialog'

export function SignInBar(props: Parameters<typeof useSignInBar>[0]) {
    const bar = useSignInBar(props)
    const { signOut } = bar
    return (
        <>
            <OfferRow
                text={bar.offer}
                signedOut={bar.line === null ? signOut.signedOut : null}
                onPress={bar.open}
            />
            <SignedInRow
                text={bar.line}
                inDrive={bar.inDrive}
                takesFocus={bar.hasSignedIn}
                isSigningOut={signOut.isBusy}
                onSignOut={signOut.signOut}
            />
            <OpenDialog
                isOpen={bar.isOpen}
                access={bar.access}
                onClose={bar.close}
                onSignedIn={bar.signedIn}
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
    /** Null when the link offers no sign-in, as a viewer link. */
    text: string | null
    signedOut: string | null
    onPress: () => void
}

function OfferRow({ text, signedOut, onPress }: OfferRowProps) {
    if (text === null && signedOut === null) return null
    return (
        <Bar>
            <SignedOut text={signedOut} />
            <Offer text={text} onPress={onPress} />
        </Bar>
    )
}

function Offer({ text, onPress }: { text: string | null; onPress: () => void }) {
    if (text === null) return null
    return (
        <>
            <Text className="flex-1 text-sm text-foreground">{text}</Text>
            <Button className="min-h-11" onPress={onPress}>
                <ButtonText>Sign in with your email</ButtonText>
            </Button>
        </>
    )
}

/** It takes the focus: the button that had it is gone. */
function SignedOut({ text }: { text: string | null }) {
    if (text === null) return null
    return (
        <ContentHeading aria-level={2} className="w-full text-sm text-foreground">
            {text}
        </ContentHeading>
    )
}

interface SignedInRowProps {
    text: string | null
    /** The item in the app, for a file that the page only shows. */
    inDrive: string | null
    /** After a sign-in: the dialog is gone, and so is the button that opened it. */
    takesFocus: boolean
    isSigningOut: boolean
    onSignOut: () => void
}

function SignedInRow({ text, inDrive, takesFocus, isSigningOut, onSignOut }: SignedInRowProps) {
    if (text === null) return null
    return (
        <Bar>
            <ContentHeading
                takesFocusOnMount={takesFocus}
                aria-level={2}
                className="min-h-11 flex-1 text-sm text-foreground"
            >
                {text}
            </ContentHeading>
            <DriveLink href={inDrive} />
            <Button
                variant="outline"
                className="min-h-11"
                isDisabled={isSigningOut}
                onPress={onSignOut}
            >
                <ButtonText>Sign out</ButtonText>
            </Button>
        </Bar>
    )
}

function DriveLink({ href }: { href: string | null }) {
    if (href === null) return null
    return (
        <PressableLink href={href as never} className="min-h-11 justify-center">
            <Text className="font-semibold text-link">Open in Drive</Text>
        </PressableLink>
    )
}
