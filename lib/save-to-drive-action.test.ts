// @vitest-environment happy-dom

import { renderHook } from '@testing-library/react'
import { expect, test } from 'vitest'
import { useSaveToDriveAction } from '../hooks/use-save-to-drive-action'

// A public page has no provider of Ferrobase, and its preview calls the hook too
test('with no provider, no file has the button', () => {
    const { result } = renderHook(() => useSaveToDriveAction())
    const source = { fileId: 'f', displayName: 'a.txt', mimeType: 'text/plain', size: 1 }
    expect(result.current.isApplicable?.(source)).toBe(false)
})
