import type { NewApiSnapshot } from '../types.js'
import type { NewApiClientApi } from './NewApiSettings.js'
import type {
  ModelDetailTarget,
  ModelDetailValue,
  ModelEntryDescriptor,
  ModelEntrySource,
  ModelEntryStatus,
} from './model-entry-contract.js'

export const NEWAPI_ENTRY_SOURCE_ID = 'newapi-oauth'
export const NEWAPI_MANAGEMENT_ENTRY_ID = 'oauth:newapi:manage'
export const NEWAPI_MANAGEMENT_RENDERER_KEY = 'newapi-management'
export const NEWAPI_ACCOUNT_RENDERER_KEY = 'newapi-account'

/** Dynamic projection of New API sites and their active OAuth accounts. */
export class NewApiModelEntrySource implements ModelEntrySource {
  readonly id = NEWAPI_ENTRY_SOURCE_ID
  readonly order = 100
  private readonly listeners = new Set<() => void>()
  private descriptors: readonly ModelEntryDescriptor[]
  private latest: NewApiSnapshot | undefined

  constructor(
    private readonly api: Pick<NewApiClientApi, 'snapshot'> & Partial<Pick<NewApiClientApi, 'saveModels'>>,
    private readonly managementLabel: () => string = () => 'New API',
  ) {
    this.descriptors = [managementDescriptor('loading', this.managementLabel())]
  }

  getSnapshot(): readonly ModelEntryDescriptor[] {
    return this.descriptors
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  async refresh(): Promise<void> {
    try {
      this.accept(await this.api.snapshot())
    } catch (error) {
      this.replace(this.descriptors.map(descriptor => ({ ...descriptor, status: 'error' })))
      throw error
    }
  }

  /** Publish an authoritative Remote snapshot obtained by any UI command. */
  accept(snapshot: NewApiSnapshot): void {
    this.latest = snapshot
    const instances = new Map(snapshot.instances.map(instance => [instance.id, instance]))
    const accounts = snapshot.accounts.flatMap((account, accountOrder): ModelEntryDescriptor[] => {
      if (account.accountId === null) return []
      const instance = instances.get(account.instanceId)
      if (instance === undefined) return []
      return [{
        id: accountEntryId(instance.id, account.accountId),
        sourceId: this.id,
        rendererKey: NEWAPI_ACCOUNT_RENDERER_KEY,
        kind: 'oauth',
        displayName: `${instance.displayName} · ${account.accountId}`,
        status: accountStatus(instance.enabled, account),
        providerIds: [instance.providerId],
        order: accountOrder,
      }]
    })
    this.replace([
      managementDescriptor(snapshot.instances.length === 0 ? 'needs-setup' : 'ready', this.managementLabel()),
      ...accounts,
    ])
  }

  target(providerId: string, modelId: string): ModelDetailTarget | undefined {
    const selected = selectedModel(this.latest, providerId, modelId)
    if (selected === undefined || this.api.saveModels === undefined) return undefined
    const { model } = selected
    return {
      id: `${providerId}/${modelId}`,
      providerId,
      modelId,
      capabilities: {
        context: true,
        maxTokens: true,
        input: ['text', 'image'],
      },
      state: {
        context: model.contextWindow ?? null,
        maxTokens: model.maxTokens ?? null,
        input: [...(model.inputModalities ?? ['text'])],
      },
      apply: async next => {
        const current = await this.api.snapshot()
        this.accept(current)
        const live = selectedModel(current, providerId, modelId)
        if (live === undefined) throw new Error(`New API model "${providerId}/${modelId}" is no longer configured`)
        const models = live.account.selectedModels.map(candidate => candidate.id === modelId
          ? applyModelDetail(candidate, next)
          : candidate)
        this.accept(await this.api.saveModels!(live.instance.id, models))
      },
    }
  }

  private replace(next: readonly ModelEntryDescriptor[]): void {
    if (sameDescriptors(this.descriptors, next)) return
    this.descriptors = next
    for (const listener of [...this.listeners]) listener()
  }
}

function selectedModel(snapshot: NewApiSnapshot | undefined, providerId: string, modelId: string) {
  const instance = snapshot?.instances.find(candidate => candidate.providerId === providerId)
  if (instance === undefined) return undefined
  const account = snapshot?.accounts.find(candidate => candidate.instanceId === instance.id)
  const model = account?.selectedModels.find(candidate => candidate.id === modelId)
  if (account === undefined || model === undefined) return undefined
  return { instance, account, model }
}

function applyModelDetail(
  model: NewApiSnapshot['accounts'][number]['selectedModels'][number],
  next: Readonly<Record<string, ModelDetailValue>>,
): NewApiSnapshot['accounts'][number]['selectedModels'][number] {
  const contextWindow = optionalPositiveInteger(next['context'], 'context')
  const maxTokens = optionalPositiveInteger(next['maxTokens'], 'maxTokens')
  const input = stringList(next['input'])
  if (input === undefined || !input.includes('text') || input.some(value => value !== 'text' && value !== 'image')) {
    throw new Error('input must contain text and only supported modalities')
  }
  return {
    id: model.id,
    name: model.name,
    protocol: model.protocol,
    ...(contextWindow === undefined ? {} : { contextWindow }),
    ...(maxTokens === undefined ? {} : { maxTokens }),
    inputModalities: input,
  }
}

function optionalPositiveInteger(value: ModelDetailValue | undefined, field: string): number | undefined {
  if (value === null || value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${field} must be a positive integer or null`)
  }
  return value
}

function stringList(value: ModelDetailValue | undefined): ('text' | 'image')[] | undefined {
  if (!Array.isArray(value) || !value.every(item => item === 'text' || item === 'image')) return undefined
  return [...value]
}

export function accountEntryId(instanceId: string, accountId: string): string {
  return `oauth:newapi:${encodeURIComponent(instanceId)}:${encodeURIComponent(accountId)}`
}

function managementDescriptor(status: ModelEntryStatus, displayName: string): ModelEntryDescriptor {
  return {
    id: NEWAPI_MANAGEMENT_ENTRY_ID,
    sourceId: NEWAPI_ENTRY_SOURCE_ID,
    rendererKey: NEWAPI_MANAGEMENT_RENDERER_KEY,
    kind: 'oauth',
    displayName,
    status,
    providerIds: [],
    order: -1,
  }
}

function accountStatus(
  enabled: boolean,
  account: NewApiSnapshot['accounts'][number],
): ModelEntryStatus {
  if (!enabled) return 'unavailable'
  if (account.discovery.phase === 'error') return 'error'
  if (account.groupId === null || account.tokenId === null || account.selectedModels.length === 0) return 'needs-setup'
  return 'ready'
}

function sameDescriptors(
  left: readonly ModelEntryDescriptor[],
  right: readonly ModelEntryDescriptor[],
): boolean {
  if (left.length !== right.length) return false
  return left.every((entry, index) => {
    const candidate = right[index]
    return candidate !== undefined
      && entry.id === candidate.id
      && entry.sourceId === candidate.sourceId
      && entry.rendererKey === candidate.rendererKey
      && entry.kind === candidate.kind
      && entry.displayName === candidate.displayName
      && entry.status === candidate.status
      && entry.order === candidate.order
      && entry.providerIds.length === candidate.providerIds.length
      && entry.providerIds.every((providerId, providerIndex) => providerId === candidate.providerIds[providerIndex])
  })
}
