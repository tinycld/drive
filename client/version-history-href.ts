import { appHref } from '@tinycld/core/client/lib/org-routes'

/** The address of the history of a file. A package that has a history route of its own gives its name. */
export const versionHistoryHref = (itemId: string, packageName = 'drive') =>
    appHref(`${packageName}/history/${itemId}`)
