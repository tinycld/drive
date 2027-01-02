// The action `move-to-folder`. The hooks get no user for the write of a rule, so the action is server code of drive: it
// makes the checks of a move by hand with the owner of the rule, and writes with full authority in the same transaction
import { type BeforeCommitContext, db, reject, type Tx } from 'ferrobase:server'
import { auditEvent } from '@tinycld/core/server/audit'
import type { ActionContext } from '@tinycld/core/server/automation/registry'
import { packageAccessOf } from '@tinycld/core/server/pkgaccess'
import { MOST_SHARED_IN_A_TREE_MOVE } from '@tinycld/drive/shared/limits'
import { canWrite } from '@tinycld/drive/shared/roles'
import { roleOn } from './access'
import { checkWrite } from './access-rows'
import { countLost, isInTrash, ownerOfRows, takeRights, tooMany } from './tree'

const ITEMS = 'drive/items'
const FIELDS = [
    'name',
    'owner',
    'parent',
    'attached_to',
    'is_folder',
    'trashed_at',
    'trashed_root',
] as const

const NOT_ACTIVE = 'The author of this rule cannot use rules any more.'
const NOT_ADMIN = 'The author of this rule is not an admin any more. An admin must save it again.'
const OTHER_OWNER =
    'This rule has another owner now, so this run stopped. The next runs use the rights of the new owner.'

/**
 * The owner of the rule, read again in the transaction of the write, as core does before each write of a rule: the owner
 * can be gone, disabled or without the role since the run started. A rule of the organization has the rights of its
 * author, who must still be an owner or an admin.
 */
async function requireRuleOwner(tx: Tx, { rule, owner }: ActionContext) {
    const fields = ['role', 'disabled', 'deleted'] as const
    const account = await tx.get('users', owner.id, { fields })
    const roles = rule.scope === 'org' ? ['owner', 'admin'] : ['owner', 'admin', 'member']
    const isActive = account?.disabled === false && account.deleted === false
    if (!isActive || !roles.includes(account.role ?? '')) {
        throw reject('rule_owner', rule.scope === 'org' ? NOT_ADMIN : NOT_ACTIVE)
    }
    const now = await tx.get('core/rules', rule.id, { fields: ['owner'] as const })
    if (now !== null && now.owner !== owner.id) throw reject('rule_owner', OTHER_OWNER)
    if ((await packageAccessOf(tx, owner, 'drive')) !== 'full') {
        throw reject('package_no_access', 'The author of this rule cannot change files.')
    }
}

async function move(tx: Tx, userId: string, itemId: string, parent: string, ruleId: string) {
    const item = await tx.get(ITEMS, itemId, { fields: FIELDS })
    const role = item && (await roleOn(tx, { id: userId }, itemId))
    // One answer for an item that does not exist and one that the user cannot write
    if (item === null || role === null || !canWrite(role)) {
        throw reject('no_such_item', 'This file does not exist.')
    }
    if ((item.parent || null) === parent) return
    // The checks of a move by hand: the target, the loop, the tree and the trash
    await checkWrite(tx, userId, item, parent)
    // The write below has full authority, and the hooks may give it no bound
    const owners = {
        before: await ownerOfRows(tx, item.parent, item.owner),
        after: await ownerOfRows(tx, parent, item.owner),
    }
    // As `drive.moveTree`: the rows go in this transaction and not in the hook, so the bound is that of the function
    const most = MOST_SHARED_IN_A_TREE_MOVE
    if ((await countLost(tx, itemId, parent, owners, most + 1)) > most) throw tooMany('move', most)
    // The hook gives `updated` only to the write of a person
    await tx.update(ITEMS, itemId, { parent, updated: Date.now() })
    await takeRights(tx, itemId, parent, owners, null)
    // The hook of the log writes nothing here: it gets no user either. No key: the transaction runs one time
    await auditEvent(tx, {
        key: null,
        verb: 'updated',
        resourceType: ITEMS,
        resourceId: itemId,
        actor: userId,
        via: null,
        metadata: { rule: ruleId },
    })
}

export async function moveToFolder(ctx: ActionContext) {
    const { record, trigger, params, owner, signal } = ctx
    // A native action is offered for each trigger
    if (record === null || trigger.collection !== ITEMS) {
        ctx.skip('This action is only for a file that started the rule.')
    }
    const item = String(record.id)
    const parent = String(params.parent)
    signal.throwIfAborted()
    // The key has the ids of the write: when the job runs again after it, the write does not run again
    await db.withActor(owner.id).transaction(
        async tx => {
            await requireRuleOwner(tx, ctx)
            await move(tx, owner.id, item, parent, ctx.rule.id)
            signal.throwIfAborted()
            return null
        },
        { key: `mv-${item}-${parent}` }
    )
}

/** A viewer reads a folder and cannot put a file into it. */
export async function mayMoveInto(folderId: string, { owner }: ActionContext) {
    const role = await roleOn(db, owner, folderId)
    return role !== null && canWrite(role)
}

const MOVE_REF = 'drive:move-to-folder'

interface StoredAction {
    uid: string
    ref: string
    params?: { parent?: string }
}

const actionsOf = (rule: { actions?: unknown } | null) =>
    (Array.isArray(rule?.actions) ? rule.actions : []) as StoredAction[]

/**
 * Refuses a rule that a person saves with a folder that its run refuses. Core only checks that the person reads the
 * folder, and cannot call `mayMoveInto` here: its `db` has no authority in a hook.
 */
export async function checkFoldersOfSave({ changes, user, db }: BeforeCommitContext<'core/rules'>) {
    if (user === null) return
    for (const { record, old } of changes) {
        if (record === null) continue
        // The kept folder is checked too when the rule goes on again, or goes to the person who changes a rule of the
        // organization. A save that turns it off always passes
        const isAsked =
            old !== null && record.enabled && (!old.enabled || record.owner !== old.owner)
        const before = actionsOf(old)
        for (const [index, { uid, ref, params }] of actionsOf(record).entries()) {
            const folder = String(params?.parent ?? '')
            if (ref !== MOVE_REF || folder === '') continue
            const kept = before.find(action => action.uid === uid && action.ref === ref)
            // A folder that is lost later must not stop a rename
            if (!isAsked && kept?.params?.parent === folder) continue
            const role = await roleOn(db, { id: record.owner }, folder)
            if (role !== null && canWrite(role) && !(await isInTrash(db, folder))) continue
            throw reject('record_unavailable', 'You cannot put files into this folder.', {
                field: `actions.${index}.params.parent`,
            })
        }
    }
}
