// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NewApiAccountConfiguration, NewApiProviderActions, NewApiProviderManagement, type NewApiClientApi } from '../src/client/NewApiSettings.js'
import { en, type LocaleKey } from '../src/client/locales.js'
import { DEFAULT_REDIRECT_URI } from '../src/constants.js'
import type { NewApiAccountConfiguration as AccountState, NewApiInstanceView, NewApiSnapshot } from '../src/types.js'

afterEach(cleanup)
beforeEach(() => { window.localStorage.clear() })

const t = (key: LocaleKey): string => en[key]

const instance = (overrides: Partial<NewApiInstanceView> = {}): NewApiInstanceView => ({
  id: 'test',
  displayName: 'test',
  issuer: 'https://ai-hub.space',
  clientId: 'dsh-public',
  providerId: 'newapi.test',
  redirectUri: DEFAULT_REDIRECT_URI,
  source: 'user',
  readOnly: false,
  enabled: true,
  ...overrides,
})

const discovery = {
  phase: 'never' as const,
  models: [],
  lastAttemptAt: null,
  lastSuccessAt: null,
  autoAttemptedAt: null,
  errorCode: null,
  errorMessage: null,
}

const accountState = (overrides: Partial<AccountState> = {}): AccountState => ({
  instanceId: 'test',
  accountId: 'acc-1',
  groupId: null,
  groupName: null,
  tokenId: null,
  tokenName: null,
  selectedModels: [],
  discovery,
  updatedAt: 1,
  ...overrides,
})

function api(snapshot: NewApiSnapshot, overrides: Partial<NewApiClientApi> = {}): NewApiClientApi {
  return {
    snapshot: vi.fn(async () => snapshot),
    addInstance: vi.fn(async () => snapshot),
    removeInstance: vi.fn(async () => snapshot),
    selectAccount: vi.fn(async () => snapshot),
    listGroups: vi.fn(async () => ({ groups: [], snapshot })),
    selectGroup: vi.fn(async () => snapshot),
    listTokens: vi.fn(async () => ({ tokens: [], snapshot })),
    ensureManagedToken: vi.fn(async () => ({ token: { id: 'tok', name: 'managed', groupId: 'g', enabled: true, expiresAt: null, unlimitedQuota: true, modelLimits: [] }, snapshot })),
    selectToken: vi.fn(async () => snapshot),
    discoverModels: vi.fn(async () => snapshot),
    saveModels: vi.fn(async () => snapshot),
    ...overrides,
  }
}

const provider = { id: 'newapi.test', displayName: 'test', description: null, homepage: null, registered: true, accounts: [] }
const account = { providerId: 'newapi.test', id: 'acc-1', displayName: 'Root User', createdAt: 1, updatedAt: 1, expiresAt: null }

describe('NewApiProviderManagement', () => {
  it('keeps the add form collapsed until the dashed card is clicked', () => {
    render(<NewApiProviderManagement api={api({ instances: [], accounts: [] })} t={t} />)
    expect(screen.getByRole('button', { name: en.addSite })).toBeTruthy()
    expect(screen.queryByLabelText(en.displayName)).toBeNull()
  })

  it('fills a slug instance id from the display name and submits it', async () => {
    const addInstance = vi.fn(async () => ({ instances: [instance()], accounts: [] }))
    render(<NewApiProviderManagement api={api({ instances: [], accounts: [] }, { addInstance })} t={t} />)
    fireEvent.click(screen.getByRole('button', { name: en.addSite }))
    fireEvent.change(screen.getByLabelText(en.displayName), { target: { value: 'Test Lab' } })
    fireEvent.change(screen.getByLabelText(en.issuer), { target: { value: 'https://newapi.example' } })
    fireEvent.click(screen.getByText(en.advancedSettings))
    await waitFor(() => { expect((screen.getByLabelText(en.instanceId) as HTMLInputElement).value).toBe('test-lab') })
    fireEvent.click(screen.getByRole('button', { name: en.add }))
    await waitFor(() => {
      expect(addInstance).toHaveBeenCalledWith({ id: 'test-lab', displayName: 'Test Lab', issuer: 'https://newapi.example' })
    })
  })
})

describe('NewApiProviderActions', () => {
  it('hides delete for read-only configured instances', async () => {
    const snapshot = vi.fn(async (): Promise<NewApiSnapshot> => ({ instances: [instance({ readOnly: true, source: 'configured' })], accounts: [] }))
    render(<NewApiProviderActions api={api({ instances: [], accounts: [] }, { snapshot })} t={t} provider={provider} />)
    await waitFor(() => { expect(snapshot).toHaveBeenCalled() })
    expect(screen.queryByRole('button', { name: `${en.remove}: test` })).toBeNull()
  })

  it('removes a user-created instance', async () => {
    const removeInstance = vi.fn(async () => ({ instances: [], accounts: [] }))
    render(<NewApiProviderActions api={api({ instances: [instance()], accounts: [] }, { removeInstance })} t={t} provider={provider} />)
    fireEvent.click(await screen.findByRole('button', { name: `${en.remove}: test` }))
    await waitFor(() => { expect(removeInstance).toHaveBeenCalledWith('test') })
  })
})

describe('NewApiAccountConfiguration', () => {
  it('only offers switching when another account is active', async () => {
    const snapshot: NewApiSnapshot = { instances: [instance()], accounts: [accountState({ accountId: 'other' })] }
    render(<NewApiAccountConfiguration api={api(snapshot)} t={t} provider={provider} account={account} />)
    expect(await screen.findByText(en.inactiveAccount)).toBeTruthy()
    expect(screen.getByRole('button', { name: en.useAccount })).toBeTruthy()
    expect(screen.queryByLabelText(en.group)).toBeNull()
    expect(screen.queryByText(en.models)).toBeNull()
  })

  it('reveals token and a collapsed models panel only after the previous step is chosen', async () => {
    const grouped: NewApiSnapshot = {
      instances: [instance()],
      accounts: [accountState({ groupId: 'gpt', groupName: 'GPT' })],
    }
    const ready: NewApiSnapshot = {
      instances: [instance()],
      accounts: [accountState({ groupId: 'gpt', groupName: 'GPT', tokenId: 'tok', tokenName: 'Token' })],
    }
    const { rerender } = render(<NewApiAccountConfiguration api={api(grouped, {
      listGroups: async () => ({ groups: [{ id: 'gpt', name: 'GPT' }], snapshot: grouped }),
    })} t={t} provider={provider} account={account} />)
    expect(await screen.findByLabelText(en.group)).toBeTruthy()
    expect(screen.getByLabelText(en.token)).toBeTruthy()
    expect(screen.queryByText(en.models)).toBeNull()

    rerender(<NewApiAccountConfiguration api={api(ready, {
      listGroups: async () => ({ groups: [{ id: 'gpt', name: 'GPT' }], snapshot: ready }),
      listTokens: async () => ({ tokens: [{ id: 'tok', name: 'Token', groupId: 'gpt', enabled: true, expiresAt: null, unlimitedQuota: true, modelLimits: [] }], snapshot: ready }),
    })} t={t} provider={provider} account={account} />)
    expect(await screen.findByText(en.models)).toBeTruthy()
    expect((screen.getByText(en.models).closest('details') as HTMLDetailsElement).open).toBe(false)
  })
})
