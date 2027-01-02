// Public. A template is a file of drive whose name ends in `.tmpl.<extension>`, such as `Report.tmpl.docx`

export type TemplateExtension = `.tmpl.${string}`

export const TEMPLATE_EXTENSIONS = {
    docx: '.tmpl.docx',
    xlsx: '.tmpl.xlsx',
} as const

/** `.docx` of `.tmpl.docx`: the end of the name of a document from such a template. */
const documentExtension = (extension: TemplateExtension) => extension.slice('.tmpl'.length)

// An upload can have `.DOCX`
const endsWith = (name: string, end: string) => name.toLowerCase().endsWith(end.toLowerCase())

export const isTemplateName = (name: string, extension: TemplateExtension) =>
    endsWith(name, extension)

/** The field `is_template` of an item. The server gives it, and the lists of templates filter on it. */
export const isTemplate = (name: string, isFolder: boolean) =>
    !isFolder && /\.tmpl\.[^.]+$/i.test(name)

/** A name that is a template already stays, so two exports do not add the end two times. */
export function toTemplateName(name: string, extension: TemplateExtension): string {
    const trimmed = name.trim()
    if (isTemplateName(trimmed, extension)) return trimmed
    const end = documentExtension(extension)
    const stem = endsWith(trimmed, end) ? trimmed.slice(0, -end.length) : trimmed
    return `${stem}${extension}`
}

/** A name that is no template stays. */
export function fromTemplateName(name: string, extension: TemplateExtension): string {
    const trimmed = name.trim()
    if (!isTemplateName(trimmed, extension)) return trimmed
    return `${trimmed.slice(0, -extension.length)}${documentExtension(extension)}`
}

/** The name that a list of templates shows. */
export function templateDisplayName(name: string, extension: TemplateExtension): string {
    const trimmed = name.trim()
    return isTemplateName(trimmed, extension) ? trimmed.slice(0, -extension.length) : trimmed
}
