import { View } from 'react-native'

/** Says to a spec which folder takes the drag. */
export function Receiving({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return <View testID="drop-target-receiving" />
}
