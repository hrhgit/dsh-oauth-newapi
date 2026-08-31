import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  None,
  allowInsecureRequests,
  authorizationCodeGrant,
  buildAuthorizationUrl,
  calculatePKCECodeChallenge,
  discovery,
  fetchUserInfo,
  randomNonce,
  randomPKCECodeVerifier,
  randomState,
} from 'openid-client'
import type { Context } from '@deepseek-ai/cordis'
import type { AuthorizationFlow } from '@deepseek-ai/dsh-authorization'
import { credentialKey, type CredentialKey } from '@deepseek-ai/dsh-credentials'
import { NEWAPI_SCOPES } from './constants.js'
import { discoverNewApi } from './discovery.js'
import type { NewApiInstanceView } from './types.js'

export interface NewApiOAuthDriverOptions {
  readonly instance: NewApiInstanceView
  readonly authorizationTimeoutMs: number
}

export interface NewApiOAuthGrant {
  readonly accountId: string
  readonly accessToken: string
  readonly refreshToken?: string
  readonly tokenType?: string
  readonly expiresAt?: number
  readonly scopes?: readonly string[]
  readonly issuer: string
}

export function credentialKeyForNewApi(instanceId: string): CredentialKey {
  return credentialKey('dsh-oauth-newapi', instanceId)
}

export function createNewApiAuthorizationFlow(ctx: Context, options: NewApiOAuthDriverOptions): AuthorizationFlow {
  const { instance } = options
  return {
    key: credentialKeyForNewApi(instance.id),
    label: instance.displayName,
    methods: [{ id: 'oauth', label: '在浏览器中登录' }],
    async run(session) {
      try {
        await discoverNewApi(instance.issuer, session.signal)
        const config = await oidcConfiguration(instance, session.signal)
        const verifier = randomPKCECodeVerifier()
        const state = randomState()
        const nonce = randomNonce()
        const authorizationUrl = buildAuthorizationUrl(config, {
          redirect_uri: instance.redirectUri,
          scope: NEWAPI_SCOPES.join(' '),
          response_type: 'code',
          code_challenge: await calculatePKCECodeChallenge(verifier),
          code_challenge_method: 'S256',
          state,
          nonce,
        })
        const callback = waitForLoopbackCallback(instance.redirectUri, session.signal)
        session.notify({
          url: authorizationUrl.href,
          message: `请在浏览器中完成 ${instance.displayName} 登录。回调地址必须是 ${instance.redirectUri}。`,
        })
        const currentUrl = await callback
        const tokens = await authorizationCodeGrant(config, currentUrl, {
          pkceCodeVerifier: verifier,
          expectedState: state,
          expectedNonce: nonce,
        })
        if (tokens.access_token.length === 0) throw new Error('OAuth server returned an empty access token')
        const claims = tokens.claims()
        const subject = claims?.sub
        if (subject === undefined || subject.length === 0) throw new Error('OIDC response does not contain a subject')
        const userInfo = await fetchUserInfo(config, tokens.access_token, subject)
        const account = accountFromUserInfo(subject, userInfo)
        await ctx.credentials.modifyRecord(credentialKeyForNewApi(instance.id), async () => ({
          kind: 'grant', payload: { ...credentialFromTokens(tokens, instance.issuer), accountId: account.id },
        }))
      } catch (error: unknown) {
        throw userFacing(error)
      }
    },
  }
}

async function oidcConfiguration(instance: NewApiInstanceView, signal: AbortSignal) {
  const issuer = new URL(instance.issuer)
  const loopbackHttp = issuer.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(issuer.hostname)
  if (issuer.protocol !== 'https:' && !loopbackHttp) {
    throw new Error('New API OAuth issuer must use HTTPS unless it is a loopback address')
  }
  return await discovery(
    issuer,
    instance.clientId,
    { redirect_uris: [instance.redirectUri], token_endpoint_auth_method: 'none' },
    None(),
    loopbackHttp ? { execute: [allowInsecureRequests] } : undefined,
  )
}

function waitForLoopbackCallback(redirectUri: string, signal: AbortSignal): Promise<URL> {
  const redirect = new URL(redirectUri)
  if (redirect.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(redirect.hostname)) {
    throw new Error('New API OAuth redirect URI must be an HTTP loopback address')
  }
  if (redirect.port.length === 0) throw new Error('New API OAuth redirect URI must include a fixed loopback port')
  return new Promise<URL>((resolve, reject) => {
    let settled = false
    const finish = (error: unknown, value?: URL): void => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', abort)
      server.close()
      if (error !== undefined) reject(error)
      else if (value !== undefined) resolve(value)
    }
    const abort = (): void => finish(signal.reason ?? new Error('OAuth login aborted'))
    const server = createServer((request, response) => {
      const current = new URL(request.url ?? '/', redirect.origin)
      if (request.method !== 'GET' || current.pathname !== redirect.pathname) {
        response.writeHead(404).end('Not found')
        return
      }
      response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' })
      response.end('OAuth sign-in completed. You may close this window.')
      finish(undefined, current)
    })
    server.once('error', error => finish(error))
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) return abort()
    server.listen(Number(redirect.port), redirect.hostname === 'localhost' ? '127.0.0.1' : redirect.hostname, () => {
      const address = server.address() as AddressInfo | null
      if (address === null) finish(new Error('OAuth callback listener did not bind'))
    })
  })
}

function accountFromUserInfo(subject: string, _userInfo: Record<string, unknown>): { readonly id: string } {
  return { id: subject }
}

function credentialFromTokens(
  tokens: { access_token: string, refresh_token?: string, token_type?: string, expires_in?: number, scope?: string },
  issuer: string,
  previousRefreshToken?: string,
): Omit<NewApiOAuthGrant, 'accountId'> {
  const refreshToken = tokens.refresh_token ?? previousRefreshToken
  return {
    accessToken: tokens.access_token,
    ...(refreshToken === undefined ? {} : { refreshToken }),
    ...(tokens.token_type === undefined ? {} : { tokenType: tokens.token_type }),
    ...(tokens.expires_in === undefined ? {} : { expiresAt: Date.now() + tokens.expires_in * 1_000 }),
    ...(tokens.scope === undefined ? {} : { scopes: tokens.scope.split(/\s+/u).filter(Boolean) }),
    issuer,
  }
}

function userFacing(error: unknown): Error {
  const message = (error instanceof Error ? error.message : String(error))
    .replace(/((?:access|refresh|id)_token["'=:\s]+)[^&\s,"'}]+/giu, '$1[redacted]')
    .replace(/(\b(?:code|token|refresh_token|access_token)=)[^&\s]+/giu, '$1[redacted]')
    .slice(0, 1_000)
  return new Error(message)
}
