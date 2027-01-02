// Public: the type of the slot `drive.documentKinds`

import type { LucideIcon } from 'lucide-react-native'
import type { TemplateExtension } from '../shared/template-naming'

/**
 * A kind of document that the menu "New" of drive can make. The server part of the package gives the content of a new
 * one (`provideDocumentKind`), and its opener (`drive.itemActions`) opens it.
 */
export interface DriveDocumentKind {
    /** The React key, with the name of the package: `widgets.sheet`. */
    id: string
    /** The stored type of the file, as the server kind has it. */
    type: string
    /** The word after "New" in the menu, such as `sheet`. */
    label: string
    /** The name of a new document, with its extension. */
    defaultName: string
    icon: LucideIcon
    /** With it, the menu also makes a document from a template of this extension. */
    templateExtension?: TemplateExtension
}

/** The default export of an entry of `drive.documentKinds`. */
export type DriveDocumentKinds = readonly DriveDocumentKind[]
