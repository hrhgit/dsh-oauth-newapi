import { resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { AdapterRegistrationHandle } from '@deepseek-ai/dsh-llm'
import type { ResolvedPiAiProviderProfile } from '@deepseek-ai/dsh-llm-pi-ai'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import type { OAuthAccountChanged } from 'dsh-oauth/types'
import { buildNewApiProfile, createNewApiAdapter } from './adapter.js'
import { DEFAULT_AUTHORIZATION_TIMEOUT_MS, providerIdFor } from './constants.js'
import { discoverNewApi, resolveNewApiOAuthClient } from './discovery.js'
import { NewApiResourceClient } from './newapi-client.js'
import { createNewApiOAuthDriver } from './oauth-driver.js'
import { NewApiStateStore } from './store.js'
import type {
  NewApiCommandResult,
  NewApiConfiguredInstance,
  NewApiDiscoveryResult,
  NewApiGroupsResult,
  NewApiInstanceInput,
  NewApiManagedTokenResult,
  NewApiSelectedModel,
  NewApiSnapshot,
  NewApiTokensResult,
} from './types.js'

export interface NewApiServiceConfig {
  readonly instances?: readonly NewApiConfiguredInstance[]
  readonly dshHome?: string
  readonly statePath?: string
  readonly authorizationTimeoutMs?: number
}

export class NewApiService extends TypertRemoteService {
  static inject = ['oauth', 'llm']
  static Config: unknown

  private readonly store: NewApiStateStore
  private readonly authorizationTimeoutMs: number
  private readonly drivers = new Map<string, () => void>()
  private profiles: ReadonlyMap<string, ResolvedPiAiProviderProfile> = new Map()
  private accountIds: ReadonlyMap<string, string> = new Map()
  private readonly adapter
  private registration: AdapterRegistrationHandle | undefined
  private readonly ready: Promise<void>

  constructor(ctx: Context, config: NewApiServiceConfig = {}) {
    super(ctx, 'newapiOAuth')
    const home = resolveDshHome(config.dshHome)
    this.store = new NewApiStateStore(resolve(config.statePath ?? `${home}/oauth/newapi.json`), [])
    this.authorizationTimeoutMs = config.authorizationTimeoutMs ?? DEFAULT_AUTHORIZATION_TIMEOUT_MS
    this.adapter = createNewApiAdapter(ctx, () => this.profiles, () => this.accountIds)
    this.ready = this.initialize(config.instances ?? [])
    ctx.on('oauth/account-changed', change => this.onAccountChanged(change))
    ctx.effect(() => async () => {
      for (const dispose of this.drivers.values()) dispose()
      this.drivers.clear()
    }, 'dsh-oauth-newapi: provider drivers')
  }

  @Remote('snapshot')
  async snapshot(): Promise<NewApiSnapshot> {
    await this.ready
    return await this.store.snapshot()
  }

  @Remote('addInstance')
  async addInstance(input: NewApiInstanceInput): Promise<NewApiCommandResult> {
    await this.ready
    validateInstanceId(input.id)
    const discovery = await discoverNewApi(input.issuer, AbortSignal.timeout(30_000))
    const oauthClient = resolveNewApiOAuthClient(input, discovery.defaultClient)
    const changed = await this.store.addUserInstance({
      id: input.id,
      displayName: input.displayName,
      issuer: input.issuer,
      ...oauthClient,
    })
    await this.reconcile()
    return { changed, snapshot: await this.store.snapshot() }
  }

  @Remote('removeInstance')
  async removeInstance(instanceId: string): Promise<NewApiCommandResult> {
    const changed = await this.store.removeUserInstance(instanceId)
    await this.reconcile()
    return { changed, snapshot: await this.store.snapshot() }
  }

  @Remote('selectAccount')
  async selectAccount(instanceId: string, accountId: string | null): Promise<NewApiCommandResult> {
    await this.requireInstance(instanceId)
    const changed = await this.store.configureAccount(instanceId, accountId)
    await this.reconcileRoutes()
    return { changed, snapshot: await this.store.snapshot() }
  }

  @Remote('listGroups')
  async listGroups(instanceId: string): Promise<NewApiGroupsResult> {
    const client = await this.resourceClient(instanceId)
    return { groups: await client.listGroups(), snapshot: await this.store.snapshot() }
  }

  @Remote('selectGroup')
  async selectGroup(instanceId: string, groupId: string, groupName: string): Promise<NewApiCommandResult> {
    const changed = await this.store.selectGroup(instanceId, groupId, groupName)
    await this.reconcileRoutes()
    return { changed, snapshot: await this.store.snapshot() }
  }

  @Remote('listTokens')
  async listTokens(instanceId: string): Promise<NewApiTokensResult> {
    const account = await this.requireAccountConfiguration(instanceId)
    if (account.groupId === null) throw new Error(`New API instance ${instanceId} has no selected group`)
    const client = await this.resourceClient(instanceId)
    return { tokens: await client.listTokens(account.groupId), snapshot: await this.store.snapshot() }
  }

  @Remote('ensureManagedToken')
  async ensureManagedToken(instanceId: string): Promise<NewApiManagedTokenResult> {
    const account = await this.requireAccountConfiguration(instanceId)
    if (account.groupId === null) throw new Error(`New API instance ${instanceId} has no selected group`)
    const token = await (await this.resourceClient(instanceId)).ensureManagedToken(account.groupId)
    await this.store.selectToken(instanceId, token.id, token.name)
    await this.maybeAutomaticDiscovery(instanceId)
    return { token, snapshot: await this.store.snapshot() }
  }

  @Remote('selectToken')
  async selectToken(instanceId: string, tokenId: string, tokenName: string): Promise<NewApiCommandResult> {
    const changed = await this.store.selectToken(instanceId, tokenId, tokenName)
    await this.reconcileRoutes()
    await this.maybeAutomaticDiscovery(instanceId)
    return { changed, snapshot: await this.store.snapshot() }
  }

  @Remote('discoverModels')
  async discoverModels(instanceId: string): Promise<NewApiDiscoveryResult> {
    return await this.runDiscovery(instanceId, false)
  }

  @Remote('saveModels')
  async saveModels(instanceId: string, models: readonly NewApiSelectedModel[]): Promise<NewApiCommandResult> {
    const protocols = new Set(models.map(model => model.protocol))
    if (protocols.size > 1) throw new Error('selected New API models must use one wire protocol per instance')
    const changed = await this.store.saveModels(instanceId, models)
    await this.reconcileRoutes()
    return { changed, snapshot: await this.store.snapshot() }
  }

  private async onAccountChanged(change: OAuthAccountChanged): Promise<void> {
    const snapshot = await this.store.snapshot()
    const instance = snapshot.instances.find(item => item.providerId === change.providerId)
    if (instance === undefined) return
    const configured = snapshot.accounts.find(account => account.instanceId === instance.id)
    if (change.operation === 'authorized') {
      await this.store.configureAccount(instance.id, change.accountId)
    } else if (change.operation === 'removed' && configured?.accountId === change.accountId) {
      await this.store.configureAccount(instance.id, null)
    }
    await this.reconcileRoutes()
  }

  private async initialize(instances: readonly NewApiConfiguredInstance[]): Promise<void> {
    const resolved = await Promise.all(instances.map(async instance => {
      validateInstanceId(instance.id)
      const discovery = await discoverNewApi(instance.issuer, AbortSignal.timeout(30_000))
      return {
        id: instance.id,
        displayName: instance.displayName,
        issuer: instance.issuer,
        ...resolveNewApiOAuthClient(instance, discovery.defaultClient),
        ...(instance.enabled === undefined ? {} : { enabled: instance.enabled }),
      }
    }))
    this.store.setConfiguredInstances(resolved)
    await this.reconcile()
  }

  private async reconcile(): Promise<void> {
    const snapshot = await this.store.snapshot()
    const live = new Set(snapshot.instances.filter(instance => instance.enabled).map(instance => instance.providerId))
    for (const instance of snapshot.instances) {
      if (!instance.enabled || this.drivers.has(instance.providerId)) continue
      const driver = createNewApiOAuthDriver({ instance, authorizationTimeoutMs: this.authorizationTimeoutMs })
      this.drivers.set(instance.providerId, this.ctx.oauth.registerProvider(driver))
    }
    for (const [providerId, dispose] of this.drivers) {
      if (live.has(providerId)) continue
      dispose()
      this.drivers.delete(providerId)
    }
    await this.reconcileRoutes()
  }

  private async reconcileRoutes(): Promise<void> {
    const snapshot = await this.store.snapshot()
    const nextProfiles = new Map<string, ResolvedPiAiProviderProfile>()
    const nextAccounts = new Map<string, string>()
    for (const account of snapshot.accounts) {
      if (account.accountId === null || account.tokenId === null || account.selectedModels.length === 0) continue
      const instance = snapshot.instances.find(item => item.id === account.instanceId && item.enabled)
      if (instance === undefined) continue
      const endpoints = (await discoverNewApi(instance.issuer, AbortSignal.timeout(30_000))).endpoints
      nextProfiles.set(instance.providerId, buildNewApiProfile({ instance, account, endpoints }))
      nextAccounts.set(instance.providerId, account.accountId)
    }
    this.profiles = nextProfiles
    this.accountIds = nextAccounts
    const routes = [...nextProfiles.keys()]
    if (this.registration === undefined) {
      if (routes.length > 0) this.registration = this.ctx.llm.registerAdapter(routes, this.adapter)
    } else {
      this.registration.replace(routes)
    }
  }

  private async maybeAutomaticDiscovery(instanceId: string): Promise<void> {
    const account = await this.requireAccountConfiguration(instanceId)
    if (account.accountId === null || account.groupId === null || account.tokenId === null) return
    if (account.selectedModels.length > 0 || account.discovery.autoAttemptedAt !== null) return
    try {
      await this.runDiscovery(instanceId, true)
    } catch (error) {
      this.ctx.logger.warn(`dsh-oauth-newapi: initial model discovery failed for ${instanceId}`)
      this.ctx.logger.warn(error)
    }
  }

  private async runDiscovery(instanceId: string, automatic: boolean): Promise<NewApiDiscoveryResult> {
    const before = await this.requireAccountConfiguration(instanceId)
    if (before.accountId === null || before.groupId === null || before.tokenId === null) {
      throw new Error(`New API instance ${instanceId} needs an account, group, and token before model discovery`)
    }
    await this.store.beginDiscovery(instanceId, automatic)
    try {
      const models = await (await this.resourceClient(instanceId)).listModels(before.tokenId)
      await this.store.finishDiscovery(instanceId, models)
      return { models, automatic, snapshot: await this.store.snapshot() }
    } catch (error: unknown) {
      await this.store.failDiscovery(instanceId, 'newapi_model_discovery_failed', safeMessage(error))
      throw error
    }
  }

  private async resourceClient(instanceId: string): Promise<NewApiResourceClient> {
    const instance = await this.requireInstance(instanceId)
    const account = await this.requireAccountConfiguration(instanceId)
    if (account.accountId === null) throw new Error(`New API instance ${instanceId} has no active OAuth account`)
    const accessToken = await this.ctx.oauth.getAccessToken(providerIdFor(instanceId), { accountId: account.accountId })
    const endpoints = (await discoverNewApi(instance.issuer, AbortSignal.timeout(30_000))).endpoints
    return new NewApiResourceClient(endpoints, accessToken, AbortSignal.timeout(60_000))
  }

  private async requireInstance(instanceId: string) {
    const instance = await this.store.instance(instanceId)
    if (instance === undefined || !instance.enabled) throw new Error(`unknown or disabled New API instance ${JSON.stringify(instanceId)}`)
    return instance
  }

  private async requireAccountConfiguration(instanceId: string) {
    await this.requireInstance(instanceId)
    const account = (await this.store.snapshot()).accounts.find(item => item.instanceId === instanceId)
    if (account === undefined) throw new Error(`New API instance ${instanceId} has no account configuration`)
    return account
  }
}

function validateInstanceId(id: string): void {
  if (!/^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/u.test(id)) {
    throw new Error('New API instance id must contain lowercase letters, digits, dots, underscores, or hyphens')
  }
}

function safeMessage(error: unknown): string {
  return (error instanceof Error ? error.message : String(error))
    .replace(/(Bearer\s+)[^\s]+/giu, '$1[redacted]')
    .slice(0, 1_000)
}
