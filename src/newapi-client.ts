import { z } from 'zod'
import { NEWAPI_TOKEN_ID_HEADER } from './constants.js'
import type {
  NewApiDiscoveredModel,
  NewApiDiscoveryEndpoints,
  NewApiGroup,
  NewApiTokenSummary,
} from './types.js'

const groupSchema = z.object({ id: z.string().min(1), name: z.string().min(1) }).readonly()
const tokenSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  group_id: z.string().min(1),
  enabled: z.boolean(),
  expires_at: z.number().int().nullable(),
  unlimited_quota: z.boolean(),
  model_limits: z.array(z.string()).readonly(),
}).readonly()
const modelSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).optional(),
  protocol: z.enum(['openai-completions', 'openai-responses']).optional(),
  context_window: z.number().int().positive().optional(),
  max_tokens: z.number().int().positive().optional(),
  input_modalities: z.array(z.enum(['text', 'image'])).readonly().optional(),
}).readonly()

export class NewApiResourceClient {
  constructor(
    private readonly endpoints: NewApiDiscoveryEndpoints,
    private readonly accessToken: string,
    private readonly signal?: AbortSignal,
  ) {}

  async listGroups(): Promise<readonly NewApiGroup[]> {
    const data = z.object({ data: z.array(groupSchema).readonly() }).parse(await this.request(this.endpoints.groupsEndpoint))
    return data.data
  }

  async listTokens(groupId: string): Promise<readonly NewApiTokenSummary[]> {
    const url = new URL(this.endpoints.tokensEndpoint)
    url.searchParams.set('group_id', groupId)
    const data = z.object({ data: z.array(tokenSchema).readonly() }).parse(await this.request(url))
    return data.data.map(tokenView)
  }

  async ensureManagedToken(groupId: string): Promise<NewApiTokenSummary> {
    const data = z.object({ data: tokenSchema }).parse(await this.request(this.endpoints.managedTokenEndpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ group_id: groupId }),
    }))
    return tokenView(data.data)
  }

  async listModels(tokenId: string): Promise<readonly NewApiDiscoveredModel[]> {
    const data = z.object({ data: z.array(modelSchema).readonly() }).parse(await this.request(this.endpoints.modelsEndpoint, {
      headers: { [NEWAPI_TOKEN_ID_HEADER]: tokenId },
    }))
    const seen = new Set<string>()
    return data.data.flatMap(model => {
      if (seen.has(model.id)) return []
      seen.add(model.id)
      return [{
        id: model.id,
        name: model.name ?? model.id,
        ...(model.protocol === undefined ? {} : { protocol: model.protocol }),
        ...(model.context_window === undefined ? {} : { contextWindow: model.context_window }),
        ...(model.max_tokens === undefined ? {} : { maxTokens: model.max_tokens }),
        ...(model.input_modalities === undefined ? {} : { inputModalities: model.input_modalities }),
      }]
    })
  }

  private async request(input: string | URL, init: RequestInit = {}): Promise<unknown> {
    const headers = new Headers(init.headers)
    headers.set('accept', 'application/json')
    headers.set('authorization', `Bearer ${this.accessToken}`)
    const response = await fetch(input, {
      ...init,
      headers,
      ...(this.signal === undefined ? {} : { signal: this.signal }),
    })
    if (!response.ok) {
      const body = (await response.text()).slice(0, 500)
      throw new Error(`New API request failed with HTTP ${response.status}${body.length === 0 ? '' : `: ${body}`}`)
    }
    return await response.json()
  }
}

function tokenView(token: z.infer<typeof tokenSchema>): NewApiTokenSummary {
  return {
    id: token.id,
    name: token.name,
    groupId: token.group_id,
    enabled: token.enabled,
    expiresAt: token.expires_at,
    unlimitedQuota: token.unlimited_quota,
    modelLimits: token.model_limits,
  }
}
