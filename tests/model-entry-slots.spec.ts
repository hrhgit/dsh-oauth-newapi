import { describe, expect, it, vi } from 'vitest'
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import { registerNewApiModelEntrySlots } from '../src/client/model-entry-slots.js'
import {
  NEWAPI_ACCOUNT_RENDERER_KEY,
  NEWAPI_MANAGEMENT_RENDERER_KEY,
} from '../src/client/model-entry-source.js'
import type { NewApiClientApi } from '../src/client/NewApiSettings.js'

describe('New API model-entry slots', () => {
  it('registers and disposes distinct management and account keyed renderers', () => {
    const keys: string[] = []
    const disposed: string[] = []
    const scope = {
      slots: {
        inject: (_name: string, mount: () => () => void) => mount(),
        register: (options: { key?: string }) => {
          const key = options.key ?? ''
          keys.push(key)
          return () => { disposed.push(key) }
        },
      },
    } as unknown as ClientContext
    const api = {} as NewApiClientApi

    const dispose = registerNewApiModelEntrySlots(scope, { api, t: vi.fn(key => key) })

    expect(keys).toEqual([NEWAPI_MANAGEMENT_RENDERER_KEY, NEWAPI_ACCOUNT_RENDERER_KEY])
    dispose()
    expect(disposed).toEqual([NEWAPI_ACCOUNT_RENDERER_KEY, NEWAPI_MANAGEMENT_RENDERER_KEY])
  })
})
