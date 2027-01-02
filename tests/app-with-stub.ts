// A copy of the app with core, drive and the fixture package `drivestub`, for a server test that needs a peer of drive
import {
    cpSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../../..')
const drive = resolve(import.meta.dirname, '..')

export const stubBinary = () => process.env.FERROBASE_BIN ?? resolve(root, '../ferrobase/ferrobase')

export function appWithStub() {
    const scratch = mkdtempSync(join(tmpdir(), 'drive-peer-'))
    const app = join(scratch, 'app')
    const appParts = ['package.json', 'tsconfig.json', 'users.ts', 'migrations', 'packages/core']
    for (const path of appParts) cpSync(join(root, path), join(app, path), { recursive: true })
    const copy = join(app, 'packages/drive')
    const parts = ['manifest.ts', 'package.json', 'tsconfig.json', 'schema.ts', 'schema']
    for (const part of [...parts, 'server', 'shared', 'migrations']) {
        cpSync(join(drive, part), join(copy, part), { recursive: true })
    }
    // The manifest names this folder. Its page imports the client parts, which the copy does not have
    mkdirSync(join(copy, 'public-routes'))
    const stub = join(app, 'packages/drivestub')
    // Not the page of the stub: it imports the client parts of drive, which the copy does not have
    const pages = join(drive, 'tests/fixtures/packages/drivestub/routes')
    cpSync(join(drive, 'tests/fixtures/packages/drivestub'), stub, {
        recursive: true,
        filter: path => path !== pages,
    })
    // `tsconfig.json` of a package extends this generated file
    for (const pkg of [copy, stub]) writeFileSync(join(pkg, 'tsconfig.ferrobase.json'), '{}')
    symlinkSync(join(root, 'node_modules'), join(app, 'node_modules'))
    // `@ferrobase/client` is `link:../ferrobase/client`
    symlinkSync(resolve(root, '../ferrobase'), join(scratch, 'ferrobase'))
    // The copy has no web part, and `uniwind` asks for a style sheet
    const packageFile = join(app, 'package.json')
    const { dependencies, ...rest } = JSON.parse(readFileSync(packageFile, 'utf8'))
    delete dependencies.uniwind
    writeFileSync(packageFile, JSON.stringify({ ...rest, dependencies }))
    mkdirSync(join(app, 'app'))
    writeFileSync(join(app, 'app/index.tsx'), 'export default () => null\n')
    return { dir: app, remove: () => rmSync(scratch, { recursive: true, force: true }) }
}
