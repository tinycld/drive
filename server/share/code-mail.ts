// The mail with the code of a guest. The server puts the code in place of `{code}`, which must be a word of its own.
// The name of the item comes from a user, so it is only in the subject
import { subjectOf } from '../invite-mail'

export const codeMail = (item: string) => ({
    subject: subjectOf(`Your code to open "${item}"`),
    text: 'Use this code to continue: {code}\n\nThe code expires in 15 minutes. If you did not ask for it, ignore this email.\n',
})
