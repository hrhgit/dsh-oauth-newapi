/**
 * Transitional copy of the host's public model-entry contract.
 *
 * The runtime capability is owned by `@deepseek-ai/dsh-client-ui-settings-models`;
 * this file only lets the plugin compile against hosts whose published type
 * package has not caught up yet. Keep this structurally identical to the host
 * contract and do not add New API-specific fields here.
 */
import type {} from '@deepseek-ai/dsh-client-ui-slots'

export type ModelDetailValue =
  | null
  | boolean
  | number
  | string
  | readonly ModelDetailValue[]
  | { readonly [key: string]: ModelDetailValue }

export interface ModelDetailTarget {
  readonly id: string
  readonly providerId: string
  readonly modelId: string
  readonly capabilities: Readonly<Record<string, ModelDetailValue>>
  readonly state: Readonly<Record<string, ModelDetailValue>>
  readonly apply: (next: Readonly<Record<string, ModelDetailValue>>) => Promise<void>
}

export type ModelEntryStatus = 'loading' | 'ready' | 'needs-setup' | 'unavailable' | 'error'

export interface ModelEntryDescriptor {
  readonly id: string
  readonly sourceId: string
  readonly rendererKey: string
  readonly kind: 'direct' | 'oauth'
  readonly displayName: string
  readonly status: ModelEntryStatus
  readonly providerIds: readonly string[]
  readonly order?: number
}

export interface ModelEntrySource {
  readonly id: string
  readonly order?: number
  getSnapshot(): readonly ModelEntryDescriptor[]
  subscribe(listener: () => void): () => void
  refresh(): void | Promise<void>
  target?(providerId: string, modelId: string): ModelDetailTarget | undefined
}

export interface ModelEntryRegistrySnapshot {
  readonly revision: number
  readonly entries: readonly ModelEntryDescriptor[]
}

export interface ModelEntryRegistryService {
  register(source: ModelEntrySource): () => void
  getSnapshot(): ModelEntryRegistrySnapshot
  subscribe(listener: () => void): () => void
  refresh(sourceId?: string): Promise<void>
  target(providerId: string, modelId: string): ModelDetailTarget | undefined
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    modelEntryRegistry: ModelEntryRegistryService
  }
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    'settings.modelCenter.entry': {
      kind: 'keyed'
      scope: 'root'
      owner: ModelEntryDescriptor
    }
  }
}
