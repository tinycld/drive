// copy-of: @tinycld/drive/schema/drive-rules.ts
// The access to an item of drive, for the rules of another collection. Drive uses this file in its own schema. A peer
// copies it to `schema/drive-rules.ts` with `schema/through-group.ts` beside it, with no change: a schema cannot import
// a file of another package. The peer names `drive` as a required peer in its manifest.
import {
    and,
    eq,
    exists,
    type FieldRef,
    or,
    peerCollection,
    type RuleExpr,
    user,
} from '@ferrobase/client/schema'
import { throughGroup } from './through-group'

const items = peerCollection('drive/items', ['owner'])
const access = peerCollection('drive/access', ['item', 'user', 'group_id', 'can_write', 'hidden'])

/** A field of the row that has the id of an item, such as `row.item`. */
type ItemRef = FieldRef<'ordered' | 'equality', string>

const isOwnedByUser = (item: ItemRef) =>
    exists(items, i => and(eq(i.id, item), eq(i.owner, user.id)))

/** The user can read the item. It counts 4 against the 8 `exists` of a rule. */
export function canReadItem(item: ItemRef): RuleExpr {
    return or(
        isOwnedByUser(item),
        exists(access, a => and(eq(a.item, item), eq(a.user, user.id), eq(a.hidden, false))),
        throughGroup(access, a => and(eq(a.item, item), eq(a.hidden, false)))
    )
}

/** The user can change the item. It also counts 4. */
export function canWriteItem(item: ItemRef): RuleExpr {
    return or(
        isOwnedByUser(item),
        exists(access, a =>
            and(eq(a.item, item), eq(a.user, user.id), eq(a.can_write, true), eq(a.hidden, false))
        ),
        throughGroup(access, a => and(eq(a.item, item), eq(a.can_write, true), eq(a.hidden, false)))
    )
}
