import { FerrobaseError } from '@ferrobase/client'
import { UserError } from '@tinycld/core/client/lib/user-error'
import { describe, expect, test } from 'vitest'
import { moveRefusal } from './move-refusal'

const refused = (reason: string) =>
    Object.assign(new FerrobaseError('rejected', 'This folder does not exist.'), { reason })

describe('the refusal of a move', () => {
    test('the item of another person says that it stays with its owner', () => {
        const error = moveRefusal(refused('no_such_folder'), false)
        expect(error).toBeInstanceOf(UserError)
        expect(error).toMatchObject({
            message: 'You can move this file only to a folder of the same owner.',
        })
    })

    test('an own item, and another refusal, keep the text of the server', () => {
        const gone = refused('no_such_folder')
        expect(moveRefusal(gone, true)).toBe(gone)
        const other = refused('parent_in_trash')
        expect(moveRefusal(other, false)).toBe(other)
    })
})
