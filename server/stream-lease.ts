// The limit of the large streams of one link or of one user that run at one time. All stream answers of all packages
// share the places of the server (`routes.streamCalls`, 16 with one shared thread; G232 of Ferrobase), so one link must
// not take all of them. A stream holds a lease in `kv`. A lease of a stream that died ends at its time
import { kv, newId } from 'ferrobase:server'

const STREAMS_AT_MOST = 8
// The longest time of a stream answer of Ferrobase
const LEASE_MS = 10 * 60_000

export interface Lease {
    release(): Promise<void>
}

/**
 * A place for one stream of `holder`, or null when all are taken. Each place is one key, and `ifAbsent` checks and takes
 * it in one step.
 */
export async function takeLease(holder: string): Promise<Lease | null> {
    const taker = newId()
    for (let place = 0; place < STREAMS_AT_MOST; place += 1) {
        const key = `stream:${holder}:${place}`
        if (await kv.set(key, taker, { ttl: LEASE_MS, ifAbsent: true })) {
            return {
                // After its time, another stream can hold the place
                async release() {
                    if ((await kv.get<string>(key)) === taker) await kv.delete(key)
                },
            }
        }
    }
    return null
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
