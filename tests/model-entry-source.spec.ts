import { describe, expect, it, vi } from 'vitest'
import {
  NEWAPI_ACCOUNT_RENDERER_KEY,
  NEWAPI_MANAGEMENT_ENTRY_ID,
  NEWAPI_MANAGEMENT_RENDERER_KEY,
  NewApiModelEntrySource,
} from '../src/client/model-entry-source.js'
import type { NewApiAccountConfiguration, NewApiSnapshot } from '../src/types.js'

describe('NewApiModelEntrySource', () => {
  it('keeps site management and signed-in accounts at the same flat entry level', () => {
    const source = new NewApiModelEntrySource({ snapshot: async () => snapshot() }, () => '添加 OAuth 站点')
    source.accept(snapshot({ accountId: 'account-1' }))

    expect(source.getSnapshot()).toEqual([
      expect.objectContaining({
        id: NEWAPI_MANAGEMENT_ENTRY_ID,
        rendererKey: NEWAPI_MANAGEMENT_RENDERER_KEY,
        kind: 'oauth',
        displayName: '添加 OAuth 站点',
        status: 'ready',
        providerIds: [],
      }),
      expect.objectContaining({
        rendererKey: NEWAPI_ACCOUNT_RENDERER_KEY,
        kind: 'oauth',
        displayName: 'Company New API · account-1',
        status: 'needs-setup',
        providerIds: ['newapi.company'],
      }),
    ])
  })

  it('does not create an account entry before OAuth login succeeds', () => {
    const source = new NewApiModelEntrySource({ snapshot: async () => snapshot() })
    source.accept(snapshot({ accountId: null }))

    expect(source.getSnapshot()).toHaveLength(1)
    expect(source.getSnapshot()[0]?.id).toBe(NEWAPI_MANAGEMENT_ENTRY_ID)
  })

  it.each([
    [{ enabled: false, selectedModels: [] }, 'unavailable'],
    [{ enabled: true, phase: 'error', selectedModels: [] }, 'error'],
    [{ enabled: true, selectedModels: [] }, 'needs-setup'],
    [{ enabled: true, selectedModels: [{ id: 'gpt', name: 'GPT', protocol: 'openai-responses' }] }, 'ready'],
  ] as const)('projects account readiness from configuration (%j)', (override, expected) => {
    const source = new NewApiModelEntrySource({ snapshot: async () => snapshot() })
    source.accept(snapshot({ accountId: 'account-1', ...override }))
    expect(source.getSnapshot()[1]?.status).toBe(expected)
  })

  it('publishes refresh failures on the management entry', async () => {
    const listener = vi.fn()
    const source = new NewApiModelEntrySource({ snapshot: async () => { throw new Error('offline') } })
    source.subscribe(listener)

    await expect(source.refresh()).rejects.toThrow('offline')
    expect(source.getSnapshot()[0]?.status).toBe('error')
    expect(listener).toHaveBeenCalledOnce()
  })

  it('keeps the last account roster visible when refresh fails', async () => {
    const source = new NewApiModelEntrySource({ snapshot: async () => { throw new Error('offline') } })
    source.accept(snapshot({ accountId: 'account-1' }))

    await expect(source.refresh()).rejects.toThrow('offline')

    expect(source.getSnapshot()).toHaveLength(2)
    expect(source.getSnapshot().map(entry => entry.status)).toEqual(['error', 'error'])
    expect(source.getSnapshot()[1]?.providerIds).toEqual(['newapi.company'])
  })

  it('publishes a newly completed account configuration after a command snapshot', () => {
    const listener = vi.fn()
    const source = new NewApiModelEntrySource({ snapshot: async () => snapshot() })
    source.accept(snapshot({ accountId: 'account-1', selectedModels: [] }))
    source.subscribe(listener)

    source.accept(snapshot({
      accountId: 'account-1',
      selectedModels: [{ id: 'gpt', name: 'GPT', protocol: 'openai-responses' }],
    }))

    expect(source.getSnapshot()[1]?.status).toBe('ready')
    expect(listener).toHaveBeenCalledOnce()
  })

  it('exposes the shared runtime-detail target and atomically saves the complete model list', async () => {
    let current = snapshot({
      accountId: 'account-1',
      selectedModels: [
        { id: 'gpt', name: 'GPT', protocol: 'openai-responses' },
        { id: 'other', name: 'Other', protocol: 'openai-responses' },
      ],
    })
    const saveModels = vi.fn(async (_instanceId, models) => {
      current = snapshot({ accountId: 'account-1', selectedModels: models })
      return current
    })
    const source = new NewApiModelEntrySource({ snapshot: async () => current, saveModels })
    source.accept(current)

    const target = source.target('newapi.company', 'gpt')
    expect(target?.capabilities).toEqual({ context: true, maxTokens: true, input: ['text', 'image'] })
    expect(target?.state).toEqual({ context: null, maxTokens: null, input: ['text'] })

    await target?.apply({ context: 131_072, maxTokens: 8_192, input: ['text', 'image'] })

    expect(saveModels).toHaveBeenCalledWith('company', [
      { id: 'gpt', name: 'GPT', protocol: 'openai-responses', contextWindow: 131_072, maxTokens: 8_192, inputModalities: ['text', 'image'] },
      { id: 'other', name: 'Other', protocol: 'openai-responses' },
    ])
  })
})

function snapshot(override: {
  readonly accountId?: string | null
  readonly enabled?: boolean
  readonly phase?: NewApiAccountConfiguration['discovery']['phase']
  readonly selectedModels?: NewApiAccountConfiguration['selectedModels']
} = {}): NewApiSnapshot {
  const accountId = override.accountId ?? null
  return {
    instances: [{
      id: 'company',
      displayName: 'Company New API',
      issuer: 'https://newapi.example',
      clientId: 'dsh-public',
      redirectUri: 'http://127.0.0.1:11456/oauth/callback',
      providerId: 'newapi.company',
      source: 'user',
      readOnly: false,
      enabled: override.enabled ?? true,
    }],
    accounts: [{
      instanceId: 'company',
      accountId,
      groupId: accountId === null ? null : 'group-1',
      groupName: accountId === null ? null : 'Group 1',
      tokenId: accountId === null ? null : 'token-1',
      tokenName: accountId === null ? null : 'Token 1',
      selectedModels: override.selectedModels ?? [],
      discovery: {
        phase: override.phase ?? 'ready',
        models: [],
        lastAttemptAt: null,
        lastSuccessAt: null,
        autoAttemptedAt: null,
        errorCode: override.phase === 'error' ? 'failed' : null,
        errorMessage: override.phase === 'error' ? 'failed' : null,
      },
      updatedAt: 1,
    }],
  }
}
