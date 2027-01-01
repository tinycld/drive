// Public: the type of the slot `drive.itemActions`

import type { Db } from '@tinycld/core/client/lib/data'
import type { LucideIcon } from 'lucide-react-native'

/** What an action knows of the file that it runs on. A folder has no actions of other packages. */
export interface DriveActionFile {
    id: string
    name: string
    mimeType: string
    size: number
    parent: string | null
    /** The id of the stored file. */
    file: string
}

export interface DriveItemAction {
    /** The React key, with the name of the package: `widgets.open`. */
    id: string
    icon: LucideIcon
    /** The text of the row in the menu of the file. */
    label: string
    /** True for the action that a double click, or a tap on a phone, runs in the place of the preview. */
    isOpener?: boolean
    /** The files that have the action. With none, each file has it, and the action never opens by itself. */
    isApplicable?: (file: DriveActionFile) => boolean
    /** It is no hook. `db` gives the calls to the server. */
    onPress: (file: DriveActionFile, context: { db: Db }) => void
}

/** The default export of an entry of `drive.itemActions`: the actions that a package adds to the menu of a file. */
export type DriveItemActions = readonly DriveItemAction[]
