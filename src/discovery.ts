import { z } from 'zod'
import { DEFAULT_REDIRECT_URI, NEWAPI_TOKEN_ID_HEADER } from './constants.js'
import type { NewApiDefaultClient, NewApiDiscoveryEndpoints, NewApiProtocol } from './types.js'

const protocolSchema = z.enum(['openai-completions', 'openai-responses'])
const extensionSchema = z.object({
  api_base_url: z.url(),
  inference_base_url: z.url(),
  groups_endpoint: z.url(),
  tokens_endpoint: z.url(),
  managed_token_endpoint: z.url(),
  models_endpoint: z.url(),
  supported_apis: z.array(protocolSchema).min(1).readonly(),
  token_id_header: z.literal(NEWAPI_TOKEN_ID_HEADER),
}).readonly()

const defaultClientSchema = z.object({
  client_id: z.string().trim().min(1),
  redirect_uris: z.array(z.url()).min(1).readonly(),
}).readonly()

const discoverySchema = z.object({
  issuer: z.url(),
  authorization_endpoint: z.url(),
  token_endpoint: z.url(),
  userinfo_endpoint: z.url(),
  revocation_endpoint: z.url(),
  jwks_uri: z.url(),
  code_challenge_methods_supported: z.array(z.string()),
  newapi_endpoints: extensionSchema,
  newapi_default_client: defaultClientSchema.optional(),
}).passthrough()

export interface ParsedNewApiDiscovery {
  readonly issuer: string
  readonly document: Readonly<Record<string, unknown>>
  readonly endpoints: NewApiDiscoveryEndpoints
  readonly defaultClient?: NewApiDefaultClient
}

export async function discoverNewApi(issuer: string, signal?: AbortSignal): Promise<ParsedNewApiDiscovery> {
  const url = new URL('.well-known/openid-configuration', ensureTrailingSlash(issuer))
  const response = await fetch(url, {
    headers: { accept: 'application/json' },
    ...(signal === undefined ? {} : { signal }),
  })
  if (!response.ok) throw new Error(`New API discovery failed with HTTP ${response.status}`)
  const parsed = discoverySchema.parse(await response.json())
  if (!sameIssuer(parsed.issuer, issuer)) throw new Error(`New API discovery issuer mismatch: expected ${issuer}`)
  if (!parsed.code_challenge_methods_supported.includes('S256')) {
    throw new Error('New API OAuth server does not advertise PKCE S256')
  }
  assertPath(parsed.authorization_endpoint, '/oauth2/authorize', 'authorization_endpoint')
  assertPath(parsed.token_endpoint, '/oauth2/token', 'token_endpoint')
  assertPath(parsed.userinfo_endpoint, '/oauth2/userinfo', 'userinfo_endpoint')
  assertPath(parsed.revocation_endpoint, '/oauth2/revoke', 'revocation_endpoint')
  assertPath(parsed.jwks_uri, '/oauth2/jwks', 'jwks_uri')
  assertPath(parsed.newapi_endpoints.groups_endpoint, '/api/oauth2/groups', 'groups_endpoint')
  assertPath(parsed.newapi_endpoints.tokens_endpoint, '/api/oauth2/tokens', 'tokens_endpoint')
  assertPath(parsed.newapi_endpoints.managed_token_endpoint, '/api/oauth2/managed-token', 'managed_token_endpoint')
  const defaultClient = parsed.newapi_default_client === undefined ? undefined : {
    clientId: parsed.newapi_default_client.client_id,
    redirectUris: parsed.newapi_default_client.redirect_uris,
  }
  return {
    issuer: parsed.issuer,
    document: parsed,
    endpoints: {
      apiBaseUrl: parsed.newapi_endpoints.api_base_url,
      inferenceBaseUrl: parsed.newapi_endpoints.inference_base_url,
      groupsEndpoint: parsed.newapi_endpoints.groups_endpoint,
      tokensEndpoint: parsed.newapi_endpoints.tokens_endpoint,
      managedTokenEndpoint: parsed.newapi_endpoints.managed_token_endpoint,
      modelsEndpoint: parsed.newapi_endpoints.models_endpoint,
      supportedProtocols: parsed.newapi_endpoints.supported_apis as readonly NewApiProtocol[],
      tokenIdHeader: parsed.newapi_endpoints.token_id_header,
    },
    ...(defaultClient === undefined ? {} : { defaultClient }),
  }
}

export function resolveNewApiOAuthClient(
  input: { readonly clientId?: string; readonly redirectUri?: string },
  defaultClient?: NewApiDefaultClient,
): { readonly clientId: string; readonly redirectUri: string } {
  const clientId = nonEmpty(input.clientId)
  const redirectUri = nonEmpty(input.redirectUri)
  if (clientId !== undefined) {
    return { clientId, redirectUri: requireLoopbackRedirect(redirectUri ?? DEFAULT_REDIRECT_URI) }
  }
  if (defaultClient === undefined) {
    throw new Error('New API discovery does not publish one unique default OAuth client; provide a Client ID in advanced settings')
  }
  const selectedRedirect = redirectUri ?? (
    defaultClient.redirectUris.includes(DEFAULT_REDIRECT_URI)
      ? DEFAULT_REDIRECT_URI
      : defaultClient.redirectUris.find(isLoopbackRedirect)
  )
  if (selectedRedirect === undefined) {
    throw new Error('New API default OAuth client does not publish a loopback redirect URI that DSH can listen on')
  }
  if (redirectUri !== undefined && !defaultClient.redirectUris.includes(redirectUri)) {
    throw new Error('The advanced redirect URI is not registered for the New API default OAuth client')
  }
  return { clientId: defaultClient.clientId, redirectUri: requireLoopbackRedirect(selectedRedirect) }
}

function ensureTrailingSlash(value: string): string {
  return value.endsWith('/') ? value : `${value}/`
}

function sameIssuer(left: string, right: string): boolean {
  return left.replace(/\/$/u, '') === right.replace(/\/$/u, '')
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed
}

function isLoopbackRedirect(value: string): boolean {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:'
      && ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)
      && parsed.port.length > 0
  } catch {
    return false
  }
}

function requireLoopbackRedirect(value: string): string {
  if (!isLoopbackRedirect(value)) {
    throw new Error('New API OAuth redirect URI must be an HTTP loopback address with a fixed port')
  }
  return value
}

function assertPath(endpoint: string, expected: string, name: string): void {
  const parsed = new URL(endpoint)
  if (parsed.pathname !== expected || parsed.search.length > 0 || parsed.hash.length > 0) {
    throw new Error(`New API discovery ${name} must use ${expected}`)
  }
}
