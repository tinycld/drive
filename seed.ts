import { defineSeed, type SeedContext } from '@ferrobase/client/seed'
import {
    FILES,
    FOLDERS,
    LINKED,
    mimeForName,
    type SeedFile,
    SHARED_FOLDER,
    STARRED_FOLDERS,
    TRASHED,
    VERSIONED,
} from '@tinycld/drive/shared/seed-data'

const OWNER = 'user@tinycld.org'
const OTHER = 'collaborator@tinycld.org'

// A fixed token for the specs. It is not a secret
const LINK_TOKEN = 'SeedShareLinkOfTheJokes'.padEnd(64, '0')

// The hooks of `server/access-rows.ts` give each item its rows of `drive/access`, so the order matters: a folder and its
// share come before the items in it
export default defineSeed(async ctx => {
    // A server that nobody has set up
    if (ctx.env === 'firstrun') return
    const owner = await ctx.users.get(OWNER)
    if (owner === null) throw new Error(`the seed of core makes ${OWNER}`)
    // `test-setup-alone` has only the owner
    const other = await ctx.users.get(OTHER)
    const people = { owner: owner.id, other: other?.id ?? null }

    await putFolders(ctx, people)
    for (const file of FILES) await putFile(ctx, people, file)
    for (const key of STARRED_FOLDERS) {
        await putStar(ctx, people.owner, ctx.id(`folder:${key}`), `folder:${key}`)
    }
    await putVersion(ctx, people.owner)
    await putLink(ctx, people.owner)
})

interface People {
    owner: string
    other: string | null
}

async function putFolders(ctx: SeedContext, people: People) {
    const folders = [...FOLDERS, { ...SHARED_FOLDER, parent: null }]
    for (const { key, name, parent } of folders) {
        const id = ctx.id(`folder:${key}`)
        await ctx.put('drive/items', {
            id,
            name,
            is_folder: true,
            mime_type: '',
            parent: parent === null ? null : ctx.id(`folder:${parent}`),
            owner: people.owner,
            created_by: people.owner,
            created_at: ctx.clock.at('-10d'),
            updated: ctx.clock.at('-10d'),
        })
        if (key === SHARED_FOLDER.key) await putShare(ctx, people, id, `folder:${key}`)
    }
}

const fileKey = (name: string) => `file:${name}`

/**
 * The fields of a stored file for a row that the seed makes. A later run leaves the file: each `files.put` makes a new
 * one, and the row would then change at each run.
 */
async function newFile(ctx: SeedContext, collection: 'drive/items', id: string, asset: string) {
    if (await ctx.db.get(collection, id, { fields: [] })) return {}
    const bytes = await ctx.assets.read(asset)
    const type = mimeForName(asset)
    const { id: file } = await ctx.files.put(bytes, { name: asset, type })
    return { file, size: bytes.byteLength }
}

async function putFile(ctx: SeedContext, people: People, seed: SeedFile) {
    const { name, folder, asset, shared, starred, description } = seed
    const id = ctx.id(fileKey(name))
    const stored = asset ? await newFile(ctx, 'drive/items', id, asset) : { size: 0 }
    const trashed = name === TRASHED.name ? ctx.clock.at(TRASHED.trashed) : null
    await ctx.put('drive/items', {
        id,
        name,
        is_folder: false,
        mime_type: mimeForName(name),
        parent: folder === null ? null : ctx.id(`folder:${folder}`),
        owner: people.owner,
        created_by: people.owner,
        description,
        trashed_at: trashed,
        created_at: ctx.clock.at('-9d'),
        updated: ctx.clock.at('-9d'),
        ...stored,
    })
    if (shared) await putShare(ctx, people, id, fileKey(name))
    if (starred) await putStar(ctx, people.owner, id, fileKey(name))
}

async function putShare(ctx: SeedContext, people: People, item: string, key: string) {
    if (people.other === null) return
    await ctx.put('drive/shares', {
        id: ctx.id(`share:${key}`),
        item,
        user: people.other,
        role: 'editor',
        created_by: people.owner,
    })
}

async function putStar(ctx: SeedContext, user: string, item: string, key: string) {
    await ctx.put('drive/item_state', {
        id: ctx.id(`state:${key}`),
        item,
        user,
        is_starred: true,
        last_viewed_at: ctx.clock.at('-1d'),
    })
}

async function putVersion(ctx: SeedContext, owner: string) {
    const id = ctx.id(`version:${VERSIONED.name}`)
    const asset = FILES.find(file => file.name === VERSIONED.name)?.asset
    if (asset === undefined) throw new Error(`${VERSIONED.name} has no bytes for a version`)
    const stored = (await ctx.db.get('drive/versions', id, { fields: [] }))
        ? {}
        : await storedBytes(ctx, asset)
    await ctx.put('drive/versions', {
        id,
        item: ctx.id(fileKey(VERSIONED.name)),
        number: 1,
        mime_type: mimeForName(asset),
        source: 'user',
        label: VERSIONED.label,
        owner,
        created_by: owner,
        created_at: ctx.clock.at(VERSIONED.made),
        ...stored,
    })
}

async function storedBytes(ctx: SeedContext, asset: string) {
    const bytes = await ctx.assets.read(asset)
    const { id: file } = await ctx.files.put(bytes, { name: asset, type: mimeForName(asset) })
    return { file, size: bytes.byteLength }
}

// Only a test environment gets a link. A seed cannot make a secret: `crypto.getRandomValues` in a seed run gives the
// same values at each run, so each person with the code would know the token
async function putLink(ctx: SeedContext, owner: string) {
    if (ctx.env !== 'test' && !ctx.env.startsWith('test-')) return
    await ctx.put('drive/share_links', {
        id: ctx.id(`link:${LINKED}`),
        token: LINK_TOKEN,
        role: 'viewer',
        is_active: true,
        item: ctx.id(fileKey(LINKED)),
        created_by: owner,
        owner,
        downloads: 0,
        day_downloads: 0,
    })
}
