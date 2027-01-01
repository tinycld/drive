// The download limits of the operator on a link of drive. Core counts with them
import { startCoreServer } from '@tinycld/core/server-test-helpers'
import { expect, test, vi } from 'vitest'
import { folder, makeLink, member, open, shareServer, textFile } from '../tests/share-kit'

shareServer({}, settings => {
    vi.stubEnv('FERROBASE_PKG_CORE_SHARE_DOWNLOADS_PER_LINK', '1')
    return startCoreServer('test', settings)
})

test('a link stops at the limit of the operator, for a file and for a zip', async () => {
    const owner = await member()
    const team = await folder(owner, 'Team')
    const file = await textFile(owner, 'plan.txt', { parent: team.id })
    const limit = { error: { code: 'download_limit' } }

    const one = await open((await makeLink(owner, file)).token)
    expect((await one.download()).status).toBe(200)
    const second = await one.download()
    expect([second.status, await second.json()]).toMatchObject([429, limit])

    const two = await open((await makeLink(owner, team)).token)
    expect((await two.zip()).status).toBe(200)
    const zip = await two.zip()
    expect([zip.status, await zip.json()]).toMatchObject([429, limit])
})
