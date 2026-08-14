export type NewApiProtocol = 'openai-completions' | 'openai-responses'
export type NewApiInstanceSource = 'configured' | 'user'
export type ModelDiscoveryPhase = 'never' | 'loading' | 'ready' | 'stale' | 'error'

export interface NewApiResolvedInstance {
  readonly id: string
  readonly displayName: string
  readonly issuer: string
  readonly clientId: string
  readonly redirectUri?: string
}

export interface NewApiConfiguredInstance extends NewApiInstanceInput {
  readonly enabled?: boolean
}

export interface NewApiInstanceInput {
  readonly id: string
  readonly displayName: string
  readonly issuer: string
  readonly clientId?: string
  readonly redirectUri?: string
}

export interface NewApiInstanceView extends NewApiResolvedInstance {
  readonly providerId: string
  readonly redirectUri: string
  readonly source: NewApiInstanceSource
  readonly readOnly: boolean
  readonly enabled: boolean
}

export interface NewApiDefaultClient {
  readonly clientId: string
  readonly redirectUris: readonly string[]
}

export interface NewApiDiscoveryEndpoints {
  readonly apiBaseUrl: string
  readonly inferenceBaseUrl: string
  readonly groupsEndpoint: string
  readonly tokensEndpoint: string
  readonly managedTokenEndpoint: string
  readonly modelsEndpoint: string
  readonly supportedProtocols: readonly NewApiProtocol[]
  readonly tokenIdHeader: 'New-Api-Token-Id'
}

export interface NewApiGroup {
  readonly id: string
  readonly name: string
}

export interface NewApiTokenSummary {
  readonly id: string
  readonly name: string
  readonly groupId: string
  readonly enabled: boolean
  readonly expiresAt: number | null
  readonly unlimitedQuota: boolean
  readonly modelLimits: readonly string[]
}

export interface NewApiDiscoveredModel {
  readonly id: string
  readonly name: string
  readonly protocol?: NewApiProtocol
  readonly contextWindow?: number
  readonly maxTokens?: number
  readonly inputModalities?: readonly ('text' | 'image')[]
}

export interface NewApiSelectedModel extends NewApiDiscoveredModel {
  readonly protocol: NewApiProtocol
}

export interface NewApiModelDiscoveryState {
  readonly phase: ModelDiscoveryPhase
  readonly models: readonly NewApiDiscoveredModel[]
  readonly lastAttemptAt: number | null
  readonly lastSuccessAt: number | null
  readonly autoAttemptedAt: number | null
  readonly errorCode: string | null
  readonly errorMessage: string | null
}

export interface NewApiAccountConfiguration {
  readonly instanceId: string
  readonly accountId: string | null
  readonly groupId: string | null
  readonly groupName: string | null
  readonly tokenId: string | null
  readonly tokenName: string | null
  readonly selectedModels: readonly NewApiSelectedModel[]
  readonly discovery: NewApiModelDiscoveryState
  readonly updatedAt: number
}

export interface NewApiSnapshot {
  readonly instances: readonly NewApiInstanceView[]
  readonly accounts: readonly NewApiAccountConfiguration[]
}

export interface NewApiCommandResult {
  readonly changed: boolean
  readonly snapshot: NewApiSnapshot
}

export interface NewApiGroupsResult {
  readonly groups: readonly NewApiGroup[]
  readonly snapshot: NewApiSnapshot
}

export interface NewApiTokensResult {
  readonly tokens: readonly NewApiTokenSummary[]
  readonly snapshot: NewApiSnapshot
}

export interface NewApiDiscoveryResult {
  readonly models: readonly NewApiDiscoveredModel[]
  readonly automatic: boolean
  readonly snapshot: NewApiSnapshot
}

export interface NewApiManagedTokenResult {
  readonly token: NewApiTokenSummary
  readonly snapshot: NewApiSnapshot
}
