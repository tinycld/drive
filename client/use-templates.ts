// Public: the templates of one kind of document that the person can read

import { usePackage } from '@ferrobase/client/react'
import { and, eq, isNull } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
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
    // A live query has no test of the end of a name. So it takes each document of the type, and the names are
    // tested here
    const { data, isLoading, isLoadingError, isCrashed } = useLiveQuery({
        queryKey: ['drive-templates', kind?.type ?? ''],
        query: q =>
            kind
                ? q
                      .from({ item: items })
                      .where(({ item }) =>
                          and(
                              eq(item.mime_type, kind.type),
                              eq(item.is_folder, false),
                              isNull(item.trashed_at)
                          )
                      )
                      .orderBy(({ item }) => item.name)
                      .orderBy(({ item }) => item.id)
                      .select(({ item }) => ({ id: item.id, name: item.name }))
                : null,
    })
    const rows = (kind && data) || []
    return {
        templates: rows.filter(row => kind && isTemplateName(row.name, kind.extension)),
        isLoading: Boolean(kind) && isLoading,
        isError: isLoadingError || isCrashed,
    }
}
