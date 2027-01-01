// The mail of an invite. It is a pure module. The name of the file, the name of the person and the message come from
// users

export interface InviteMail {
    sender: string
    item: string
    message: string
    link: string
}

// `mail.send` refuses these in a subject: line ends, and each character that is not visible or that turns the text
const HIDDEN = /(?:\p{Cc}|\p{Cf}|\p{Default_Ignorable_Code_Point}|\u2028|\u2029|\u2800)+/gu
const SUBJECT_BYTES = 512

function cutToBytes(text: string, most: number) {
    const bytes = new TextEncoder().encode(text)
    if (bytes.length <= most) return text
    // A character that the cut splits is left out
    let end = most
    while (end > 0 && ((bytes[end] ?? 0) & 0xc0) === 0x80) end -= 1
    return new TextDecoder().decode(bytes.subarray(0, end))
}

const ENTITIES: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
}
const escaped = (text: string) =>
    text.replace(/[&<>"']/g, character => ENTITIES[character] ?? character)

/** A line that has text of a user, as a subject that `mail.send` takes. */
export const subjectOf = (line: string) =>
    cutToBytes(line.toWellFormed().replace(HIDDEN, ' '), SUBJECT_BYTES)

export function inviteMail({ sender, item, message, link }: InviteMail) {
    const quoted = message ? `${message}\n\n` : ''
    const note = message ? `<p style="white-space: pre-wrap">${escaped(message)}</p>` : ''
    return {
        subject: subjectOf(`${sender} shared "${item}" with you`),
        text: `${sender} shared "${item}" with you.\n\n${quoted}Open: ${link}\n`,
        html:
            `<p><strong>${escaped(sender)}</strong> shared &quot;${escaped(item)}&quot; with you.</p>` +
            `${note}<p><a href="${escaped(link)}">Open</a></p>`,
    }
}
