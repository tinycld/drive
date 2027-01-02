import type { FerrobaseCollection } from '@ferrobase/client'
import { eq, type InitialQueryBuilder } from '@tanstack/db'
import { materialize } from '@tanstack/react-db'
import type { useUsers } from '@tinycld/core/client/lib/use-users'
import type schema from '../schema'

export interface Sources {
    items: FerrobaseCollection<typeof schema.items>
    users: ReturnType<typeof useUsers>
}

/** The rows of a list of items, each with its owner. Each list builds on it, so each has the same row type. */
export const itemRows = (q: InitialQueryBuilder, { items, users }: Sources) =>
    q.from({ item: items }).select(({ item }) => ({
        id: item.id,
        name: item.name,
        isFolder: item.is_folder,
        mimeType: item.mime_type,
        parent: item.parent,
        ownerId: item.owner,
        size: item.size,
        file: item.file,
        preview: item.preview,
        updated: item.updated,
        trashedAt: item.trashed_at,
        owner: materialize(
            q
                .from({ user: users })
                .where(({ user }) => eq(user.id, item.owner))
                .findOne()
        ),
    }))
