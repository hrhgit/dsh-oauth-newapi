import { createProvider } from '@earendil-works/pi-ai'
import type { Api, Model, Provider } from '@earendil-works/pi-ai'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import { openAIResponsesApi } from '@earendil-works/pi-ai/api/openai-responses.lazy'
import type { Context } from '@deepseek-ai/cordis'
import { resolveRetryPolicy } from '@deepseek-ai/dsh-llm'
import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai'
import type { ResolvedPiAiProviderProfile } from '@deepseek-ai/dsh-llm-pi-ai'
import { credentialKeyForNewApi, type NewApiOAuthGrant } from './oauth-driver.js'
import type {} from './global.js'
import {
  DEFAULT_CONTEXT_WINDOW,
  DEFAULT_MAX_TOKENS,
  DEFAULT_STREAM_IDLE_TIMEOUT_MS,
  NEWAPI_TOKEN_ID_HEADER,
} from './constants.js'
import type { NewApiAccountConfiguration, NewApiDiscoveryEndpoints, NewApiInstanceView, NewApiSelectedModel } from './types.js'

export interface NewApiAdapterRoute {
  readonly instance: NewApiInstanceView
  readonly account: NewApiAccountConfiguration
  readonly endpoints: NewApiDiscoveryEndpoints
}

export function createNewApiAdapter(
  ctx: Context,
  profiles: () => ReadonlyMap<string, ResolvedPiAiProviderProfile>,
): PiAiAdapter {
  return new PiAiAdapter({
    profiles,
    resolveApiKey: async provider => {
      const instanceId = provider.replace(/^newapi\./u, '')
      const record = await ctx.credentials.readRecord(credentialKeyForNewApi(instanceId))
      const grant = record?.kind === 'grant' ? record.payload as Partial<NewApiOAuthGrant> : undefined
      if (grant?.accessToken === undefined) throw new Error(`New API route ${provider} has no OAuth credential`)
      return grant.accessToken
    },
    resolveAttachments: () => ctx.get('attachments'),
  })
}

export function buildNewApiProfile(route: NewApiAdapterRoute): ResolvedPiAiProviderProfile {
  const tokenId = route.account.tokenId
  if (tokenId === null) throw new Error(`New API instance ${route.instance.id} has no selected token`)
  const models = route.account.selectedModels
  if (models.length === 0) throw new Error(`New API instance ${route.instance.id} has no selected models`)
  const protocols = new Set(models.map(model => model.protocol))
  if (protocols.size !== 1) throw new Error('one New API route cannot mix Chat Completions and Responses models')
  const protocol = models[0]?.protocol
  if (protocol === undefined || !route.endpoints.supportedProtocols.includes(protocol)) {
    throw new Error(`New API instance ${route.instance.id} does not advertise the selected model protocol`)
  }
  const provider = providerFor(route, models, protocol)
  return {
    provider: route.instance.providerId,
    displayName: route.instance.displayName,
    api: protocol,
    baseURL: route.endpoints.inferenceBaseUrl,
    headers: { [NEWAPI_TOKEN_ID_HEADER]: tokenId },
    streamIdleTimeoutMs: DEFAULT_STREAM_IDLE_TIMEOUT_MS,
    retryPolicy: resolveRetryPolicy(undefined, `dsh-oauth-newapi ${route.instance.id} retryPolicy`),
    configuredMaxTokens: new Map(),
    piProvider: provider,
  }
}

function providerFor(
  route: NewApiAdapterRoute,
  selected: readonly NewApiSelectedModel[],
  protocol: 'openai-completions' | 'openai-responses',
): Provider {
  const models: Model<Api>[] = selected.map(model => ({
    id: model.id,
    name: model.name,
    provider: route.instance.providerId,
    api: protocol,
    baseUrl: route.endpoints.inferenceBaseUrl,
    reasoning: false,
    input: [...(model.inputModalities ?? ['text'])],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: model.contextWindow ?? DEFAULT_CONTEXT_WINDOW,
    maxTokens: model.maxTokens ?? DEFAULT_MAX_TOKENS,
  }))
  return createProvider({
    id: route.instance.providerId,
    name: route.instance.displayName,
    baseUrl: route.endpoints.inferenceBaseUrl,
    auth: {
      apiKey: {
        name: `${route.instance.displayName} OAuth`,
        resolve: ({ credential }) => Promise.resolve({
          auth: credential?.key === undefined ? {} : { apiKey: credential.key },
          source: 'dsh-oauth-newapi',
        }),
      },
    },
    models,
    api: protocol === 'openai-responses' ? openAIResponsesApi() : openAICompletionsApi(),
  })
}
