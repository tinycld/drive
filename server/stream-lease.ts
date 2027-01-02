// The limit of the large streams of one link or of one user that run at one time. All stream answers of all packages
// share the places of the server (`routes.streamCalls`, 16 with one shared thread; G232 of Ferrobase), so one link must
// not take all of them. A stream holds a lease in `kv`. A lease of a stream that died ends at its time
import { type Db, kv, log, newId, type RouteContext } from 'ferrobase:server'

const LINK_AT_MOST = 8
// Of the places of a link, so that one visitor cannot close the link for all the others
const NETWORK_AT_MOST = 4
const USER_AT_MOST = 8
// The longest time of a stream answer of Ferrobase, unless the server has a higher setting
const LEASE_MS = 10 * 60_000

export interface Lease {
    release(): Promise<void>
}

/** The places of one holder: a link, one network in a link, or a user. */
export interface Places {
    holder: string
    atMost: number
    /** The link of the holder, for the log. */
    link?: string
}

export const userPlaces = (user: string): Places[] => [
    { holder: `user:${user}`, atMost: USER_AT_MOST },
]

/** A stream of a link takes a place of the link, and one of the network of the visitor in that link. */
export function linkPlaces(link: string, client: RouteContext<true>['client']): Places[] {
    const all = { holder: `link:${link}`, atMost: LINK_AT_MOST, link }
    if (client === null) return [all]
    // The key has the network while the lease lives, as a key of `kv.limit` does. So no log has a key
    return [all, { holder: `link:${link}:net:${client.network}`, atMost: NETWORK_AT_MOST }]
}

/** The key of a free place that `taker` now holds, or null. `ifAbsent` checks and takes it in one step. */
async function takeOne({ holder, atMost }: Places, taker: string) {
    for (let place = 0; place < atMost; place += 1) {
        const key = `stream:${holder}:${place}`
        if (await kv.set(key, taker, { ttl: LEASE_MS, ifAbsent: true })) return key
    }
    return null
}

async function free(keys: string[], taker: string) {
    for (const key of keys) {
        // After its time, another stream can hold the place
        if ((await kv.get<string>(key)) === taker) await kv.delete(key)
    }
}

function leaseOf(keys: string[], taker: string, link?: string): Lease {
    // A download that is complete must not fail for a place that stays: it is free at the end of its time
    async function freeAll() {
        try {
            await free(keys, taker)
        } catch (error) {
            log.warn('drive.stream', 'place_not_freed', {
                count: keys.length,
                ...(link && { link }),
                error: String(error),
            })
        }
    }
    // One time only. A visitor who goes away while a read is on its way ends the stream twice (`cancel`, and the throw
    // of that read). Two frees at one time both see their place as own, and the late delete can take the place that
    // another stream has by then
    let released: Promise<void> | undefined
    return {
        release() {
            released ??= freeAll()
            return released
        },
    }
}

async function hasFreeOne({ holder, atMost }: Places) {
    for (let place = 0; place < atMost; place += 1) {
        if ((await kv.get(`stream:${holder}:${place}`)) == null) return true
    }
    return false
}

/** True when each of `places` has one free now. It takes none, so a stream can still be refused. */
export async function hasPlace(places: readonly Places[]) {
    for (const wanted of places) {
        if (!(await hasFreeOne(wanted))) return false
    }
    return true
}

/**
 * One place of each of `places` for one stream, or null when one of them has none free. All are taken in one step: the
 * throw of the transaction gives back the places that it took.
 */
export async function takeLease(
    db: Pick<Db, 'transaction'>,
    places: readonly Places[]
): Promise<Lease | null> {
    const taker = newId()
    let isFull = false
    try {
        const keys = await db.transaction(async () => {
            const taken: string[] = []
            for (const wanted of places) {
                const key = await takeOne(wanted, taker)
                isFull = key === null
                if (key === null) throw new Error('no place for a stream')
                taken.push(key)
            }
            return taken
        })
        return leaseOf(keys, taker, places[0]?.link)
    } catch (error) {
        if (isFull) return null
        throw error
    }
}

export const tooManyStreams = () =>
    Response.json(
        {
            error: {
                code: 'too_many_downloads',
                message:
                    'Too many downloads run at this time. Wait until one of them ends, then try again.',
            },
        },
        { status: 429, headers: { 'Retry-After': '60' } }
    )

export interface Source {
    next(): Promise<IteratorResult<Uint8Array, void> | ReadableStreamReadResult<Uint8Array>>
    /** Closes what the source holds open. */
    return(): Promise<unknown>
}

/**
 * The body of a stream answer. The end of the stream frees its place, and also an error and a visitor who goes away.
 */
export function leasedStream(source: Source, lease: Lease) {
    return new ReadableStream<Uint8Array>({
        async pull(controller) {
            try {
                const step = await source.next()
                if (!step.done) {
                    controller.enqueue(step.value)
                    return
                }
                await lease.release()
                controller.close()
            } catch (error) {
                await lease.release()
                throw error
            }
        },
        // The visitor went away
        async cancel() {
            try {
                await source.return()
            } finally {
                await lease.release()
            }
        },
    })
}
