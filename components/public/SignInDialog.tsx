import { ContentHeading } from '@tinycld/core/client/components/ContentHeading'
import { PressableLink } from '@tinycld/core/client/components/PressableLink'
import { packageHref } from '@tinycld/core/client/lib/org-routes'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Dialog } from '@tinycld/core/client/ui/dialog'
import { FormErrorSummary, TextInput } from '@tinycld/core/client/ui/form'
import { Text, View } from 'react-native'
import {
    type ShareAccess,
    type ShareSignIn,
    useCodeForm,
    useShareSignIn,
} from '../../hooks/use-share-sign-in'

interface SignInDialogProps {
    access: ShareAccess
    onClose: () => void
    onSignedIn: () => void
}

export function SignInDialog({ access, onClose, onSignedIn }: SignInDialogProps) {
    const signIn = useShareSignIn(access)
    return (
        <Dialog isOpen onClose={onClose} title="Sign in with your email">
            <EmailStep signIn={signIn} onClose={onClose} />
            <CodeStep signIn={signIn} access={access} onSignedIn={onSignedIn} />
        </Dialog>
    )
}

function EmailStep({ signIn, onClose }: { signIn: ShareSignIn; onClose: () => void }) {
    if (signIn.sent !== null) return null
    const { control, errors, isBusy, submit } = signIn.email
    return (
        <>
            <Dialog.Body>
                <Text className="mb-3 text-sm text-muted-foreground">
                    We send you a code by email. You need no password.
                </Text>
                <FormErrorSummary errors={errors} title={null} isEnabled={Boolean(errors.root)} />
                <TextInput
                    control={control}
                    name="email"
                    label="Email"
                    autoCapitalize="none"
                    autoComplete="email"
                    keyboardType="email-address"
                    autoFocus
                    onSubmitEditing={submit}
                />
            </Dialog.Body>
            <Dialog.Footer>
                <Dialog.CancelButton onPress={onClose} />
                <Dialog.ActionButton label="Send code" onPress={submit} isDisabled={isBusy} />
            </Dialog.Footer>
        </>
    )
}

interface CodeStepProps {
    signIn: ShareSignIn
    access: ShareAccess
    onSignedIn: () => void
}

function CodeStep({ signIn, access, onSignedIn }: CodeStepProps) {
    const { sent, setSent, startAgain } = signIn
    if (sent === null) return null
    return (
        <CodeForm
            key={sent.email}
            {...access}
            sent={sent}
            onNewCode={setSent}
            onDone={onSignedIn}
            onStartAgain={startAgain}
        />
    )
}

type CodeFormProps = Parameters<typeof useCodeForm>[0] & { onStartAgain: () => void }

function CodeForm({ onStartAgain, ...options }: CodeFormProps) {
    const { control, errors, isBusy, needsAccount, submit, ...code } = useCodeForm(options)
    const { needsSignOut, isSignedOut, signOut, isAskingCode, sendAgain } = code
    const { id, email } = options.sent
    return (
        <>
            <Dialog.Body>
                {/* A new code brings the focus back here */}
                <ContentHeading
                    step={id}
                    aria-level={2}
                    className="mb-3 text-sm text-muted-foreground"
                >
                    We sent a code to {email}.
                </ContentHeading>
                <FormErrorSummary errors={errors} title={null} isEnabled={Boolean(errors.root)} />
                <AccountLink isVisible={needsAccount} />
                <SignOutButton isVisible={needsSignOut} isBusy={isBusy} onPress={signOut} />
                <SignedOut isVisible={isSignedOut} />
                <TextInput
                    control={control}
                    name="code"
                    label="Code"
                    autoComplete="one-time-code"
                    keyboardType="number-pad"
                    onSubmitEditing={submit}
                />
                <TextInput
                    control={control}
                    name="name"
                    label="Your name"
                    hint="For your first sign-in. Other people see it."
                    autoComplete="name"
                    onSubmitEditing={submit}
                />
                <Button
                    variant="outline"
                    className="mt-3 min-h-11 self-start"
                    isDisabled={isAskingCode}
                    onPress={sendAgain}
                >
                    <ButtonText>Send a new code</ButtonText>
                </Button>
            </Dialog.Body>
            <Dialog.Footer>
                <Dialog.CancelButton label="Use another address" onPress={onStartAgain} />
                <Dialog.ActionButton label="Sign in" onPress={submit} isDisabled={isBusy} />
            </Dialog.Footer>
        </>
    )
}

interface SignOutButtonProps {
    isVisible: boolean
    isBusy: boolean
    onPress: () => void
}

function SignOutButton({ isVisible, isBusy, onPress }: SignOutButtonProps) {
    if (!isVisible) return null
    return (
        <Button
            variant="outline"
            className="mb-3 min-h-11 self-start"
            isDisabled={isBusy}
            onPress={onPress}
        >
            <ButtonText>Sign out</ButtonText>
        </Button>
    )
}

/** It takes the focus: the button that had it is gone. */
function SignedOut({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <ContentHeading aria-level={2} className="mb-3 text-sm text-foreground">
            You are signed out. Select “Sign in” again.
        </ContentHeading>
    )
}

/** For a person with an account of the organization: the app has the sign-in. */
function AccountLink({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    // Core has no return address, so the sign-in does not lead back here
    return (
        <View className="mb-3">
            <PressableLink href={packageHref('drive') as never} className="min-h-11 justify-center">
                <Text className="font-semibold text-link">Sign in</Text>
            </PressableLink>
            <Text className="text-sm text-muted-foreground">
                Open the link again after you sign in.
            </Text>
        </View>
    )
}
