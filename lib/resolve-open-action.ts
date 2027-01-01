import type { DriveActionFile, DriveItemAction, DriveItemActions } from '../client/item-actions'

/** The actions of other packages that a file has. */
export const actionsFor = (file: DriveActionFile, actions: DriveItemActions): DriveItemAction[] =>
    actions.filter(action => action.isApplicable?.(file) !== false)

/**
 * The action that opens the file, or null for the preview. Only an opener that says that the file is its own: an action
 * such as an export must never run on a double click.
 */
export const resolveOpenAction = (
    file: DriveActionFile,
    actions: DriveItemActions
): DriveItemAction | null =>
    actions.find(action => action.isOpener && action.isApplicable?.(file)) ?? null
