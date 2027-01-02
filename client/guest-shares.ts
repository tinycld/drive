import type { GuestShares } from '@tinycld/core/client/lib/members/guest-shares'

// The server code gives a guest the writes that a share permits (`server/guards.ts`)
export default true satisfies GuestShares
