import { FerrobaseError } from '@ferrobase/client'
import { UserError } from '@tinycld/core/client/lib/user-error'

/**
 * The error that a move gives to the user. The server has one answer for a folder that does not exist and for one that
 * takes no item of this owner. The picker offers folders that exist, so for the item of another person it is the second.
 */
export function moveRefusal(error: unknown, isOwn: boolean): unknown {
    const isNoFolder = error instanceof FerrobaseError && error.reason === 'no_such_folder'
    if (isOwn || !isNoFolder) return error
    return new UserError('You can move this file only to a folder of the same owner.')
}
