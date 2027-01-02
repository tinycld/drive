// @vitest-environment happy-dom
// A page stays mounted behind the next one, and a device gives its views places in the window as for any other

import { IsFocusedContext } from '@react-navigation/native'
import { cleanup, renderHook } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import type { ViewInstance } from 'react-native'
import { afterEach, describe, expect, it } from 'vitest'
import { measureAll, targetAt, targets } from '../components/dnd/targets'
import { useDropTarget } from '../components/dnd/use-drop-target'
import type { ActionItem } from './action-item'

// The same place for each folder
const view = {
    measureInWindow: (place: (x: number, y: number, width: number, height: number) => void) =>
        place(0, 0, 100, 100),
} as unknown as ViewInstance

function folderOfPage(id: string, isFocused: boolean) {
    const wrapper = ({ children }: { children: ReactNode }) =>
        createElement(IsFocusedContext.Provider, { value: isFocused }, children)
    const { result } = renderHook(
        () => useDropTarget({ folder: id, above: [] }, { isRow: false, name: id }),
        { wrapper }
    )
    result.current.ref(view)
}

const file = { id: 'file', parent: null, isFolder: false } as ActionItem

afterEach(cleanup)

describe('the folders of a drop', () => {
    it('are those of the page in front, also when a hidden page has one at that place', async () => {
        folderOfPage('hidden', false)
        folderOfPage('shown', true)
        await measureAll()
        const key = targetAt({ x: 50, y: 50 }, [file])
        expect(key && targets.get(key)?.name()).toBe('shown')
    })
})
