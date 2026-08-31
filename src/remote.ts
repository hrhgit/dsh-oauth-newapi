import type { RemoteResult, TypertRemoteContribution } from '@deepseek-ai/dsh-typert-protocol'
import { z } from 'zod'
import type {
  NewApiCommandResult,
  NewApiDiscoveryResult,
  NewApiGroupsResult,
  NewApiInstanceInput,
  NewApiManagedTokenResult,
  NewApiSelectedModel,
  NewApiSnapshot,
  NewApiTokensResult,
} from './types.js'

const protocol = z.enum(['openai-completions', 'openai-responses'])
const instanceInputObject = z.object({
  id: z.string(), displayName: z.string(), issuer: z.string(), clientId: z.string().optional(), redirectUri: z.string().optional(),
})
const instanceInput = instanceInputObject.readonly()
const instance = instanceInputObject.extend({
  clientId: z.string(), providerId: z.string(), redirectUri: z.string(), source: z.enum(['configured', 'user']),
  readOnly: z.boolean(), enabled: z.boolean(),
}).readonly()
const group = z.object({ id: z.string(), name: z.string() }).readonly()
const token = z.object({
  id: z.string(), name: z.string(), groupId: z.string(), enabled: z.boolean(), expiresAt: z.number().nullable(),
  unlimitedQuota: z.boolean(), modelLimits: z.array(z.string()).readonly(),
}).readonly()
const modelObject = z.object({
  id: z.string(), name: z.string(), protocol: protocol.optional(), contextWindow: z.number().optional(),
  maxTokens: z.number().optional(), inputModalities: z.array(z.enum(['text', 'image'])).readonly().optional(),
})
const model = modelObject.readonly()
const selectedModel = modelObject.extend({ protocol }).readonly()
const discovery = z.object({
  phase: z.enum(['never', 'loading', 'ready', 'stale', 'error']), models: z.array(model).readonly(),
  lastAttemptAt: z.number().nullable(), lastSuccessAt: z.number().nullable(), autoAttemptedAt: z.number().nullable(),
  errorCode: z.string().nullable(), errorMessage: z.string().nullable(),
}).readonly()
const account = z.object({
  instanceId: z.string(), accountId: z.string().nullable(), groupId: z.string().nullable(), groupName: z.string().nullable(),
  tokenId: z.string().nullable(), tokenName: z.string().nullable(), selectedModels: z.array(selectedModel).readonly(),
  discovery, updatedAt: z.number(),
}).readonly()
const snapshot = z.object({ instances: z.array(instance).readonly(), accounts: z.array(account).readonly() }).readonly()
const command = z.object({ changed: z.boolean(), snapshot }).readonly()
const groups = z.object({ groups: z.array(group).readonly(), snapshot }).readonly()
const tokens = z.object({ tokens: z.array(token).readonly(), snapshot }).readonly()
const managedToken = z.object({ token, snapshot }).readonly()
const discovered = z.object({ models: z.array(model).readonly(), automatic: z.boolean(), snapshot }).readonly()
const login = z.object({ url: z.string().url(), snapshot }).readonly()

const strict = (typeSymbol: string, schema: z.ZodType) => ({ mode: 'strict' as const, typeSymbol, schema })
const parameter = (name: string, schema: z.ZodType) => ({
  name, wire: name, source: 'json' as const, codec: strict(`dsh-oauth-newapi/types#${name}`, schema),
})
const descriptor = (method: string, parameters: readonly ReturnType<typeof parameter>[], result: z.ZodType, resultType: string) => ({
  id: `dsh-oauth-newapi#newapiOAuth/${method}`,
  service: 'newapiOAuth', namespace: 'newapiOAuth', method, invocation: { kind: 'direct' as const }, parameters,
  result: strict(`dsh-oauth-newapi/types#${resultType}`, result),
})

const descriptors = [
  descriptor('snapshot', [], snapshot, 'NewApiSnapshot'),
  descriptor('addInstance', [parameter('input', instanceInput)], command, 'NewApiCommandResult'),
  descriptor('removeInstance', [parameter('instanceId', z.string())], command, 'NewApiCommandResult'),
  descriptor('startLogin', [parameter('instanceId', z.string())], login, 'NewApiLoginResult'),
  descriptor('cancelLogin', [parameter('instanceId', z.string())], snapshot, 'NewApiSnapshot'),
  descriptor('selectAccount', [parameter('instanceId', z.string()), parameter('accountId', z.string().nullable())], command, 'NewApiCommandResult'),
  descriptor('listGroups', [parameter('instanceId', z.string())], groups, 'NewApiGroupsResult'),
  descriptor('selectGroup', [parameter('instanceId', z.string()), parameter('groupId', z.string()), parameter('groupName', z.string())], command, 'NewApiCommandResult'),
  descriptor('listTokens', [parameter('instanceId', z.string())], tokens, 'NewApiTokensResult'),
  descriptor('ensureManagedToken', [parameter('instanceId', z.string())], managedToken, 'NewApiManagedTokenResult'),
  descriptor('selectToken', [parameter('instanceId', z.string()), parameter('tokenId', z.string()), parameter('tokenName', z.string())], command, 'NewApiCommandResult'),
  descriptor('discoverModels', [parameter('instanceId', z.string())], discovered, 'NewApiDiscoveryResult'),
  descriptor('saveModels', [parameter('instanceId', z.string()), parameter('models', z.array(selectedModel).readonly())], command, 'NewApiCommandResult'),
] as const

export const TYPERT_REMOTE: TypertRemoteContribution = { package: 'dsh-oauth-newapi', descriptors }
export const TYPERT = {
  package: 'dsh-oauth-newapi', face: 'host', schemas: [], invocations: descriptors,
  model: { services: [], events: [], objects: [] },
}

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface TypertRemoteMap {
    'newapiOAuth/snapshot': () => Promise<RemoteResult<NewApiSnapshot>>
    'newapiOAuth/addInstance': (input: NewApiInstanceInput) => Promise<RemoteResult<NewApiCommandResult>>
    'newapiOAuth/removeInstance': (instanceId: string) => Promise<RemoteResult<NewApiCommandResult>>
    'newapiOAuth/startLogin': (instanceId: string) => Promise<RemoteResult<{ readonly url: string; readonly snapshot: NewApiSnapshot }>>
    'newapiOAuth/cancelLogin': (instanceId: string) => Promise<RemoteResult<NewApiSnapshot>>
    'newapiOAuth/selectAccount': (instanceId: string, accountId: string | null) => Promise<RemoteResult<NewApiCommandResult>>
    'newapiOAuth/listGroups': (instanceId: string) => Promise<RemoteResult<NewApiGroupsResult>>
    'newapiOAuth/selectGroup': (instanceId: string, groupId: string, groupName: string) => Promise<RemoteResult<NewApiCommandResult>>
    'newapiOAuth/listTokens': (instanceId: string) => Promise<RemoteResult<NewApiTokensResult>>
    'newapiOAuth/ensureManagedToken': (instanceId: string) => Promise<RemoteResult<NewApiManagedTokenResult>>
    'newapiOAuth/selectToken': (instanceId: string, tokenId: string, tokenName: string) => Promise<RemoteResult<NewApiCommandResult>>
    'newapiOAuth/discoverModels': (instanceId: string) => Promise<RemoteResult<NewApiDiscoveryResult>>
    'newapiOAuth/saveModels': (instanceId: string, models: readonly NewApiSelectedModel[]) => Promise<RemoteResult<NewApiCommandResult>>
  }
  interface TypertRemoteNamespaceMap {
    newapiOAuth: {
      snapshot: () => Promise<RemoteResult<NewApiSnapshot>>
      addInstance: (input: NewApiInstanceInput) => Promise<RemoteResult<NewApiCommandResult>>
      removeInstance: (instanceId: string) => Promise<RemoteResult<NewApiCommandResult>>
      startLogin: (instanceId: string) => Promise<RemoteResult<{ readonly url: string; readonly snapshot: NewApiSnapshot }>>
      cancelLogin: (instanceId: string) => Promise<RemoteResult<NewApiSnapshot>>
      selectAccount: (instanceId: string, accountId: string | null) => Promise<RemoteResult<NewApiCommandResult>>
      listGroups: (instanceId: string) => Promise<RemoteResult<NewApiGroupsResult>>
      selectGroup: (instanceId: string, groupId: string, groupName: string) => Promise<RemoteResult<NewApiCommandResult>>
      listTokens: (instanceId: string) => Promise<RemoteResult<NewApiTokensResult>>
      ensureManagedToken: (instanceId: string) => Promise<RemoteResult<NewApiManagedTokenResult>>
      selectToken: (instanceId: string, tokenId: string, tokenName: string) => Promise<RemoteResult<NewApiCommandResult>>
      discoverModels: (instanceId: string) => Promise<RemoteResult<NewApiDiscoveryResult>>
      saveModels: (instanceId: string, models: readonly NewApiSelectedModel[]) => Promise<RemoteResult<NewApiCommandResult>>
    }
  }
}

export default TYPERT_REMOTE
