import { expect, test } from 'vitest'
import { foldersToCheck } from './rule-folders'

const move = (uid: string, parent: string) => ({
    uid,
    ref: 'drive:move-to-folder',
    params: { parent },
})
const rule = (owner: string, actions: unknown, enabled = true) => ({ owner, enabled, actions })

test('each folder of one owner is checked one time, at its first action', () => {
    const actions = [...Array.from({ length: 100 }, (_, n) => move(`u${n}`, 'f')), move('v', 'g')]
    const changes = [
        { record: rule('alice', actions), old: null },
        { record: rule('alice', actions), old: null },
        { record: rule('bob', [move('a', 'f')]), old: null },
    ]
    expect(foldersToCheck(changes)).toEqual([
        { owner: 'alice', folder: 'f', index: 0 },
        { owner: 'alice', folder: 'g', index: 100 },
        { owner: 'bob', folder: 'f', index: 0 },
    ])
})

test('a kept folder is checked only when the rule goes on again or gets another owner', () => {
    const actions = [move('a', 'f')]
    const kept = (record: object, old: object) => foldersToCheck([{ record, old } as never])
    expect(kept(rule('alice', actions), rule('alice', actions))).toEqual([])
    expect(kept(rule('alice', actions, false), rule('alice', actions))).toEqual([])
    const asked = [{ owner: 'alice', folder: 'f', index: 0 }]
    expect(kept(rule('alice', actions), rule('alice', actions, false))).toEqual(asked)
    expect(kept(rule('alice', actions), rule('bob', actions))).toEqual(asked)
    expect(kept(rule('alice', [move('a', 'g')]), rule('alice', actions))).toHaveLength(1)
})

test('another action, an action with no folder and a deleted rule ask nothing', () => {
    const others = [{ uid: 'a', ref: 'core:notify', params: { parent: 'f' } }, move('b', '')]
    expect(foldersToCheck([{ record: rule('alice', others), old: null }])).toEqual([])
    expect(foldersToCheck([{ record: null, old: rule('alice', [move('a', 'f')]) }])).toEqual([])
    expect(foldersToCheck([{ record: rule('alice', null), old: null }])).toEqual([])
})
