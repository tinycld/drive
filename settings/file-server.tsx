import { PressableLink } from '@tinycld/core/client/components/PressableLink'
import { SectionCard } from '@tinycld/core/client/components/settings/SectionCard'
import { openHelp } from '@tinycld/core/client/lib/help/open-help'
import { appHref } from '@tinycld/core/client/lib/org-routes'
import { Button, ButtonIcon, ButtonText } from '@tinycld/core/client/ui/button'
import { Check, Copy } from 'lucide-react-native'
import { ScrollView, Text, View } from 'react-native'
import { useFileServer } from '../hooks/use-file-server'

export default function FileServerSettings() {
    const { address, isCopied, copy } = useFileServer()
    return (
        <ScrollView contentContainerClassName="p-5">
            <SectionCard>
                <View className="gap-3">
                    <Text className="text-sm text-muted-foreground">
                        With this address, the file manager of a computer shows your Drive as a
                        network folder (WebDAV). Sign in there with your email and an app password.
                    </Text>
                    <Address address={address} isCopied={isCopied} onCopy={copy} />
                    <View className="flex-row flex-wrap gap-4">
                        <Button
                            variant="link"
                            className="px-0"
                            onPress={() => openHelp('drive:webdav')}
                        >
                            <ButtonText>How to connect</ButtonText>
                        </Button>
                        <PressableLink
                            href={appHref('settings/security')}
                            className="justify-center"
                        >
                            <Text className="text-sm font-medium text-primary">App passwords</Text>
                        </PressableLink>
                    </View>
                </View>
            </SectionCard>
        </ScrollView>
    )
}

interface AddressProps {
    address: string | null
    isCopied: boolean
    onCopy: (address: string) => void
}

function Address({ address, isCopied, onCopy }: AddressProps) {
    if (address === null) {
        return (
            <Text className="text-sm text-foreground">
                The app does not know the address of the server, so there is no address to copy.
                Connect the app to your server again.
            </Text>
        )
    }
    return (
        <>
            <View className="rounded-lg border border-border bg-surface p-3">
                <Text
                    testID="drive-file-server-address"
                    selectable
                    className="font-mono text-sm text-foreground"
                >
                    {address}
                </Text>
            </View>
            <View className="flex-row">
                <Button size="sm" onPress={() => onCopy(address)}>
                    <ButtonIcon as={isCopied ? Check : Copy} />
                    <ButtonText>{isCopied ? 'Copied' : 'Copy address'}</ButtonText>
                </Button>
            </View>
        </>
    )
}
