import { describe, expect, it, vi } from 'vitest'
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import { apply } from '../src/client/index.js'
import {
  NEWAPI_ACCOUNT_RENDERER_KEY,
  NEWAPI_ENTRY_SOURCE_ID,
  NEWAPI_MANAGEMENT_RENDERER_KEY,
} from '../src/client/model-entry-source.js'
import type { NewApiSnapshot } from '../src/types.js'

describe('New API client contribution', () => {
  it('registers the source and keyed entry slots without a dynamic context guard', async () => {
    const events: string[] = []
    const { ctx, registeredSource } = clientContext(events)

    const dispose = await apply(ctx)

    expect('inject' in (ctx as unknown as object)).toBe(false)
    expect(registeredSource()).toMatchObject({ id: NEWAPI_ENTRY_SOURCE_ID })
    expect(events).toEqual([
      'remote:mount',
      'locale:register',
      'source:register',
      `slot:${NEWAPI_MANAGEMENT_RENDERER_KEY}:register`,
      `slot:${NEWAPI_ACCOUNT_RENDERER_KEY}:register`,
    ])

    await dispose()
    expect(events.slice(-5)).toEqual([
      `slot:${NEWAPI_ACCOUNT_RENDERER_KEY}:dispose`,
      `slot:${NEWAPI_MANAGEMENT_RENDERER_KEY}:dispose`,
      'source:dispose',
      'locale:dispose',
      'remote:dispose',
    ])
  })

  it('rolls back slots, source, locale, and remote when later initialization fails', async () => {
    const events: string[] = []
    const { ctx } = clientContext(events, { failSlot: NEWAPI_ACCOUNT_RENDERER_KEY })

    await expect(apply(ctx)).rejects.toThrow('account slot failed')
    expect(events).toEqual([
      'remote:mount',
      'locale:register',
      'source:register',
      `slot:${NEWAPI_MANAGEMENT_RENDERER_KEY}:register`,
      `slot:${NEWAPI_ACCOUNT_RENDERER_KEY}:register`,
      `slot:${NEWAPI_MANAGEMENT_RENDERER_KEY}:dispose`,
      'source:dispose',
      'locale:dispose',
      'remote:dispose',
    ])
  })
})

function clientContext(
  events: string[],
  options: { readonly failSlot?: string } = {},
): { readonly ctx: ClientContext; readonly registeredSource: () => unknown } {
  let source: unknown
  const ctx = {
    remote: {
      $mount: vi.fn(async () => {
        events.push('remote:mount')
        return async () => { events.push('remote:dispose') }
      }),
      newapiOAuth: {
        snapshot: vi.fn(async () => ({ ok: true, value: emptySnapshot() })),
      },
    },
    locale: {
      register: vi.fn(() => {
        events.push('locale:register')
        return () => { events.push('locale:dispose') }
      }),
      bind: vi.fn(() => (key: string) => key),
    },
    modelEntryRegistry: {
      register: vi.fn((next: unknown) => {
        source = next
        events.push('source:register')
        return () => { events.push('source:dispose') }
      }),
      refresh: vi.fn(async () => undefined),
    },
    effect: vi.fn((mount: () => (() => void)) => mount()),
    get: vi.fn((name: string) => name === 'remote.newapiOAuth' ? ctx.remote.newapiOAuth : undefined),
    slots: {
      inject: vi.fn((_name: string, mount: () => (() => void)) => mount()),
      register: vi.fn((entry: { readonly key: string }) => {
        events.push(`slot:${entry.key}:register`)
        if (entry.key === options.failSlot) throw new Error('account slot failed')
        return () => { events.push(`slot:${entry.key}:dispose`) }
      }),
    },
  } as unknown as ClientContext
  return { ctx, registeredSource: () => source }
}

function emptySnapshot(): NewApiSnapshot {
  return { instances: [], accounts: [] }
}
