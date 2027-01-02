// Public: the templates of one kind of document that the person can read

import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { and, eq, isNull } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { MOST_ITEMS } from '../hooks/use-folder-items'
import schema from '../schema'
import { isTemplateName, type TemplateExtension } from '../shared/template-naming'

export interface TemplateKind {
    extension: TemplateExtension
    /** The stored type of the documents */
    type: string
}

/** With no kind, there is no template and no request. */
export function useTemplates(kind: TemplateKind | undefined) {
    const items = usePackage('drive').collection(schema.items)
    const { userId } = useFerrobase()
    const { data, isLoading, isLoadingError, isCrashed } = useLiveQuery({
        queryKey: ['drive-templates', kind?.type ?? ''],
        query: q =>
            kind
                ? q
                      .from({ item: items })
                      .where(({ item }) =>
                          and(
                              eq(item.is_template, true),
                              eq(item.mime_type, kind.type),
                              eq(item.is_folder, false),
                              isNull(item.trashed_at)
                          )
                      )
                      .orderBy(({ item }) => item.name)
                      .orderBy(({ item }) => item.id)
                      // One more, to know if there are more than the list shows
                      .limit(MOST_ITEMS + 1)
                      .select(({ item }) => ({ id: item.id, name: item.name, owner: item.owner }))
                : null,
    })
    const rows = (kind && data) || []
    return {
        templates: rows
            .slice(0, MOST_ITEMS)
            // A file of the type can have the template end of another kind
            .filter(row => kind && isTemplateName(row.name, kind.extension))
            .map(({ id, name, owner }) => ({ id, name, isOwn: owner === userId })),
        isCut: rows.length > MOST_ITEMS,
        isLoading: Boolean(kind) && isLoading,
        isError: isLoadingError || isCrashed,
    }
}
