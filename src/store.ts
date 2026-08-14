import { mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { z } from 'zod'
import { DEFAULT_REDIRECT_URI, providerIdFor } from './constants.js'
import type {
  NewApiAccountConfiguration,
  NewApiDiscoveredModel,
  NewApiInstanceView,
  NewApiModelDiscoveryState,
  NewApiResolvedInstance,
  NewApiSelectedModel,
  NewApiSnapshot,
} from './types.js'

const instanceSchema = z.object({
  id: z.string(), displayName: z.string(), issuer: z.url(), clientId: z.string(), redirectUri: z.url().optional(),
}).readonly()
const modelObject = z.object({
  id: z.string(), name: z.string(), protocol: z.enum(['openai-completions', 'openai-responses']).optional(),
  contextWindow: z.number().positive().optional(), maxTokens: z.number().positive().optional(),
  inputModalities: z.array(z.enum(['text', 'image'])).readonly().optional(),
})
const modelSchema = modelObject.readonly()
const selectedModelSchema = modelObject.extend({ protocol: z.enum(['openai-completions', 'openai-responses']) }).readonly()
const discoverySchema = z.object({
  phase: z.enum(['never', 'loading', 'ready', 'stale', 'error']),
  models: z.array(modelSchema).readonly(), lastAttemptAt: z.number().nullable(), lastSuccessAt: z.number().nullable(),
  autoAttemptedAt: z.number().nullable(), errorCode: z.string().nullable(), errorMessage: z.string().nullable(),
}).readonly()
const accountSchema = z.object({
  instanceId: z.string(), accountId: z.string().nullable(), groupId: z.string().nullable(), groupName: z.string().nullable(),
  tokenId: z.string().nullable(), tokenName: z.string().nullable(), selectedModels: z.array(selectedModelSchema).readonly(),
  discovery: discoverySchema, updatedAt: z.number(),
}).readonly()
const documentSchema = z.object({
  schemaVersion: z.literal(1), userInstances: z.array(instanceSchema).readonly(), accounts: z.array(accountSchema).readonly(),
}).readonly()

interface StoreDocument {
  readonly schemaVersion: 1
  readonly userInstances: readonly NewApiResolvedInstance[]
  readonly accounts: readonly NewApiAccountConfiguration[]
}

export class NewApiStateStore {
  constructor(
    readonly path: string,
    private configuredInstances: readonly (NewApiResolvedInstance & { readonly enabled?: boolean })[],
  ) {}

  setConfiguredInstances(instances: readonly (NewApiResolvedInstance & { readonly enabled?: boolean })[]): void {
    this.configuredInstances = instances
  }

  async snapshot(): Promise<NewApiSnapshot> {
    const document = await this.read()
    return { instances: this.mergeInstances(document.userInstances), accounts: document.accounts }
  }

  async instance(id: string): Promise<NewApiInstanceView | undefined> {
    return (await this.snapshot()).instances.find(instance => instance.id === id)
  }

  async addUserInstance(input: NewApiResolvedInstance): Promise<boolean> {
    if (this.configuredInstances.some(instance => instance.id === input.id)) {
      throw new Error(`New API instance ${JSON.stringify(input.id)} is managed by Cordis configuration`)
    }
    return await this.mutate(document => {
      const previous = document.userInstances.find(instance => instance.id === input.id)
      const next = [...document.userInstances.filter(instance => instance.id !== input.id), input]
      return { value: JSON.stringify(previous) !== JSON.stringify(input), document: { ...document, userInstances: next } }
    })
  }

  async removeUserInstance(id: string): Promise<boolean> {
    if (this.configuredInstances.some(instance => instance.id === id)) {
      throw new Error(`New API instance ${JSON.stringify(id)} is managed by Cordis configuration`)
    }
    return await this.mutate(document => {
      const exists = document.userInstances.some(instance => instance.id === id)
      return {
        value: exists,
        document: exists ? {
          ...document,
          userInstances: document.userInstances.filter(instance => instance.id !== id),
          accounts: document.accounts.filter(account => account.instanceId !== id),
        } : document,
      }
    })
  }

  async configureAccount(instanceId: string, accountId: string | null): Promise<boolean> {
    return await this.updateAccount(instanceId, current => {
      if (current.accountId === accountId) return current
      return { ...emptyAccount(instanceId), accountId, updatedAt: Date.now() }
    })
  }

  async selectGroup(instanceId: string, groupId: string, groupName: string): Promise<boolean> {
    return await this.updateAccount(instanceId, current => {
      if (current.groupId === groupId && current.groupName === groupName) return current
      return {
        ...current, groupId, groupName, tokenId: null, tokenName: null,
        discovery: stale(current.discovery), updatedAt: Date.now(),
      }
    })
  }

  async selectToken(instanceId: string, tokenId: string, tokenName: string): Promise<boolean> {
    return await this.updateAccount(instanceId, current => {
      if (current.tokenId === tokenId && current.tokenName === tokenName) return current
      return {
        ...current, tokenId, tokenName, discovery: stale(current.discovery), updatedAt: Date.now(),
      }
    })
  }

  async saveModels(instanceId: string, models: readonly NewApiSelectedModel[]): Promise<boolean> {
    return await this.updateAccount(instanceId, current => ({ ...current, selectedModels: models, updatedAt: Date.now() }))
  }

  async beginDiscovery(instanceId: string, automatic: boolean): Promise<NewApiAccountConfiguration> {
    let result: NewApiAccountConfiguration | undefined
    await this.updateAccount(instanceId, current => {
      if (automatic && current.discovery.autoAttemptedAt !== null) {
        throw new Error(`automatic model discovery already attempted for New API instance ${instanceId}`)
      }
      const now = Date.now()
      result = {
        ...current,
        discovery: {
          ...current.discovery,
          phase: 'loading',
          lastAttemptAt: now,
          ...(automatic ? { autoAttemptedAt: now } : {}),
          errorCode: null,
          errorMessage: null,
        },
        updatedAt: now,
      }
      return result
    })
    if (result === undefined) throw new Error('model discovery state was not persisted')
    return result
  }

  async finishDiscovery(instanceId: string, models: readonly NewApiDiscoveredModel[]): Promise<void> {
    await this.updateAccount(instanceId, current => ({
      ...current,
      discovery: { ...current.discovery, phase: 'ready', models, lastSuccessAt: Date.now(), errorCode: null, errorMessage: null },
      updatedAt: Date.now(),
    }))
  }

  async failDiscovery(instanceId: string, code: string, message: string): Promise<void> {
    await this.updateAccount(instanceId, current => ({
      ...current,
      discovery: { ...current.discovery, phase: 'error', errorCode: code, errorMessage: message.slice(0, 1_000) },
      updatedAt: Date.now(),
    }))
  }

  private async updateAccount(
    instanceId: string,
    update: (current: NewApiAccountConfiguration) => NewApiAccountConfiguration,
  ): Promise<boolean> {
    return await this.mutate(document => {
      const current = document.accounts.find(account => account.instanceId === instanceId) ?? emptyAccount(instanceId)
      const next = update(current)
      const changed = JSON.stringify(current) !== JSON.stringify(next)
      return {
        value: changed,
        document: changed ? {
          ...document,
          accounts: [...document.accounts.filter(account => account.instanceId !== instanceId), next],
        } : document,
      }
    })
  }

  private mergeInstances(userInstances: readonly NewApiResolvedInstance[]): NewApiInstanceView[] {
    const merged = new Map<string, NewApiInstanceView>()
    for (const instance of userInstances) merged.set(instance.id, instanceView(instance, 'user', true))
    for (const instance of this.configuredInstances) {
      merged.set(instance.id, {
        ...instanceView(instance, 'configured', false),
        enabled: instance.enabled ?? true,
      })
    }
    return [...merged.values()].sort((left, right) => left.displayName.localeCompare(right.displayName))
  }

  private async mutate<T>(operation: (document: StoreDocument) => { readonly value: T, readonly document: StoreDocument }): Promise<T> {
    await mkdir(dirname(this.path), { recursive: true, mode: 0o700 })
    return await withFileLock(this.path, async () => {
      const result = operation(await this.read())
      await writeFileAtomic(this.path, `${JSON.stringify(result.document, null, 2)}\n`, { mode: 0o600, dirMode: 0o700 })
      return result.value
    })
  }

  private async read(): Promise<StoreDocument> {
    let text: string
    try {
      text = await readFile(this.path, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { schemaVersion: 1, userInstances: [], accounts: [] }
      throw error
    }
    const parsed = documentSchema.parse(JSON.parse(text))
    return parsed as unknown as StoreDocument
  }
}

function instanceView(
  instance: NewApiResolvedInstance,
  source: 'configured' | 'user',
  editable: boolean,
): NewApiInstanceView {
  return {
    id: instance.id,
    displayName: instance.displayName,
    issuer: instance.issuer,
    clientId: instance.clientId,
    redirectUri: instance.redirectUri ?? DEFAULT_REDIRECT_URI,
    providerId: providerIdFor(instance.id),
    source,
    readOnly: !editable,
    enabled: true,
  }
}

function emptyDiscovery(): NewApiModelDiscoveryState {
  return {
    phase: 'never', models: [], lastAttemptAt: null, lastSuccessAt: null,
    autoAttemptedAt: null, errorCode: null, errorMessage: null,
  }
}

function emptyAccount(instanceId: string): NewApiAccountConfiguration {
  return {
    instanceId, accountId: null, groupId: null, groupName: null, tokenId: null, tokenName: null,
    selectedModels: [], discovery: emptyDiscovery(), updatedAt: Date.now(),
  }
}

function stale(discovery: NewApiModelDiscoveryState): NewApiModelDiscoveryState {
  return discovery.models.length === 0
    ? { ...discovery, phase: discovery.autoAttemptedAt === null ? 'never' : 'stale', errorCode: null, errorMessage: null }
    : { ...discovery, phase: 'stale', errorCode: null, errorMessage: null }
}
