import { describe, expect, it } from 'vitest'
import { buildNewApiProfile } from '../src/adapter.js'
import { NEWAPI_TOKEN_ID_HEADER } from '../src/constants.js'

const instance = {
  id: 'site', displayName: 'Site', issuer: 'https://site.example', clientId: 'client',
  redirectUri: 'http://127.0.0.1:1456/oauth/callback', providerId: 'newapi.site', source: 'configured' as const,
  readOnly: true, enabled: true,
}
const discovery = {
  phase: 'ready' as const, models: [], lastAttemptAt: 1, lastSuccessAt: 1, autoAttemptedAt: 1,
  errorCode: null, errorMessage: null,
}
const endpoints = {
  apiBaseUrl: 'https://site.example/api', inferenceBaseUrl: 'https://site.example/v1',
  groupsEndpoint: 'https://site.example/api/oauth2/groups', tokensEndpoint: 'https://site.example/api/oauth2/tokens',
  managedTokenEndpoint: 'https://site.example/api/oauth2/managed-token', modelsEndpoint: 'https://site.example/v1/models',
  supportedProtocols: ['openai-completions', 'openai-responses'] as const, tokenIdHeader: NEWAPI_TOKEN_ID_HEADER,
}

describe('New API model adapter profile', () => {
  it('binds the token id header without storing an OAuth token', () => {
    const profile = buildNewApiProfile({
      instance, endpoints,
      account: {
        instanceId: 'site', accountId: 'account', groupId: 'g1', groupName: 'Group', tokenId: 't1', tokenName: 'Token',
        selectedModels: [{ id: 'model-a', name: 'Model A', protocol: 'openai-completions' }], discovery, updatedAt: 1,
      },
    })
    expect(profile.headers).toEqual({ [NEWAPI_TOKEN_ID_HEADER]: 't1' })
    expect(JSON.stringify(profile)).not.toContain('oauth-access')
  })

  it('rejects mixed protocols on one provider route', () => {
    expect(() => buildNewApiProfile({
      instance, endpoints,
      account: {
        instanceId: 'site', accountId: 'account', groupId: 'g1', groupName: 'Group', tokenId: 't1', tokenName: 'Token',
        selectedModels: [
          { id: 'model-a', name: 'Model A', protocol: 'openai-completions' },
          { id: 'model-b', name: 'Model B', protocol: 'openai-responses' },
        ], discovery, updatedAt: 1,
      },
    })).toThrow('cannot mix')
  })
})
