import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_REDIRECT_URI, NEWAPI_SCOPES, NEWAPI_TOKEN_ID_HEADER } from '../src/constants.js'
import { discoverNewApi, resolveNewApiOAuthClient } from '../src/discovery.js'
import { NewApiResourceClient } from '../src/newapi-client.js'

const servers: ReturnType<typeof createServer>[] = []

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => server.close(() => resolve()))))
})

async function serve(handler: Parameters<typeof createServer>[0]): Promise<string> {
  const server = createServer(handler)
  servers.push(server)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

describe('New API protocol contract', () => {
  it('requires the stable discovery extension and PKCE S256', async () => {
    let base = ''
    base = await serve((_request, response) => {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({
        issuer: base,
        authorization_endpoint: `${base}/oauth2/authorize`, token_endpoint: `${base}/oauth2/token`,
        userinfo_endpoint: `${base}/oauth2/userinfo`, revocation_endpoint: `${base}/oauth2/revoke`, jwks_uri: `${base}/oauth2/jwks`,
        code_challenge_methods_supported: ['S256'],
        newapi_default_client: {
          client_id: 'dsh-public',
          redirect_uris: [DEFAULT_REDIRECT_URI],
        },
        newapi_endpoints: {
          api_base_url: `${base}/api`, inference_base_url: `${base}/v1`, groups_endpoint: `${base}/api/oauth2/groups`,
          tokens_endpoint: `${base}/api/oauth2/tokens`, managed_token_endpoint: `${base}/api/oauth2/managed-token`,
          models_endpoint: `${base}/v1/models`, supported_apis: ['openai-completions'],
          token_id_header: NEWAPI_TOKEN_ID_HEADER,
        },
      }))
    })
    const discovered = await discoverNewApi(base)
    expect(discovered.endpoints.modelsEndpoint).toBe(`${base}/v1/models`)
    expect(discovered.endpoints.tokenIdHeader).toBe(NEWAPI_TOKEN_ID_HEADER)
    expect(discovered.defaultClient).toEqual({ clientId: 'dsh-public', redirectUris: [DEFAULT_REDIRECT_URI] })
    expect(resolveNewApiOAuthClient({}, discovered.defaultClient)).toEqual({
      clientId: 'dsh-public',
      redirectUri: DEFAULT_REDIRECT_URI,
    })
    expect(NEWAPI_SCOPES).toContain('newapi:inference')
  })

  it('keeps manual OAuth client settings as an advanced compatibility override', () => {
    expect(resolveNewApiOAuthClient({
      clientId: 'legacy-client',
      redirectUri: 'http://127.0.0.1:22556/oauth/callback',
    }, {
      clientId: 'default-client',
      redirectUris: [DEFAULT_REDIRECT_URI],
    })).toEqual({
      clientId: 'legacy-client',
      redirectUri: 'http://127.0.0.1:22556/oauth/callback',
    })
    expect(() => resolveNewApiOAuthClient({})).toThrow('does not publish one unique default OAuth client')
  })

  it('rejects an unregistered redirect override for the discovered default client', () => {
    expect(() => resolveNewApiOAuthClient({
      redirectUri: 'http://127.0.0.1:22556/oauth/callback',
    }, {
      clientId: 'default-client',
      redirectUris: [DEFAULT_REDIRECT_URI],
    })).toThrow('is not registered')
  })

  it('rejects the superseded discovery object and resource paths', async () => {
    let base = ''
    base = await serve((_request, response) => {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({
        issuer: base,
        authorization_endpoint: `${base}/oauth2/authorize`, token_endpoint: `${base}/oauth2/token`,
        userinfo_endpoint: `${base}/oauth2/userinfo`, revocation_endpoint: `${base}/oauth2/revoke`, jwks_uri: `${base}/oauth2/jwks`,
        code_challenge_methods_supported: ['S256'],
        newapi: {
          api_base_url: `${base}/api`, inference_base_url: `${base}/v1`, groups_endpoint: `${base}/api/oauth/groups`,
          tokens_endpoint: `${base}/api/oauth/tokens`, managed_token_endpoint: `${base}/api/oauth/tokens/managed`,
          models_endpoint: `${base}/v1/models`, supported_protocols: ['openai-completions'], token_id_header: NEWAPI_TOKEN_ID_HEADER,
        },
      }))
    })
    await expect(discoverNewApi(base)).rejects.toThrow()
  })

  it('sends OAuth Bearer and token id while normalizing resource responses', async () => {
    const requests: Array<{ path: string, authorization?: string, token?: string }> = []
    const base = await serve((request, response) => {
      requests.push({
        path: request.url ?? '',
        ...(request.headers.authorization === undefined ? {} : { authorization: request.headers.authorization }),
        ...(request.headers[NEWAPI_TOKEN_ID_HEADER.toLowerCase()] === undefined
          ? {}
          : { token: String(request.headers[NEWAPI_TOKEN_ID_HEADER.toLowerCase()]) }),
      })
      response.setHeader('content-type', 'application/json')
      if (request.url?.startsWith('/groups')) return response.end('{"data":[{"id":"g1","name":"Group 1"}]}')
      if (request.url?.startsWith('/tokens')) return response.end('{"data":[{"id":"t1","name":"Token 1","group_id":"g1","enabled":true,"expires_at":null,"unlimited_quota":true,"model_limits":[]}]}')
      return response.end('{"data":[{"id":"model-a"},{"id":"model-a"},{"id":"model-b","protocol":"openai-responses"}]}')
    })
    const client = new NewApiResourceClient({
      apiBaseUrl: base, inferenceBaseUrl: `${base}/v1`, groupsEndpoint: `${base}/groups`, tokensEndpoint: `${base}/tokens`,
      managedTokenEndpoint: `${base}/managed`, modelsEndpoint: `${base}/models`, supportedProtocols: ['openai-completions', 'openai-responses'],
      tokenIdHeader: NEWAPI_TOKEN_ID_HEADER,
    }, 'oauth-access')
    expect(await client.listGroups()).toEqual([{ id: 'g1', name: 'Group 1' }])
    expect(await client.listTokens('g1')).toEqual([expect.objectContaining({ id: 't1', groupId: 'g1' })])
    expect(await client.listModels('t1')).toEqual([
      { id: 'model-a', name: 'model-a' },
      { id: 'model-b', name: 'model-b', protocol: 'openai-responses' },
    ])
    expect(requests.every(request => request.authorization === 'Bearer oauth-access')).toBe(true)
    expect(requests.at(-1)?.token).toBe('t1')
  })
})
