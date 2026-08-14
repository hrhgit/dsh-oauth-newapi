import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  None,
  authorizationCodeGrant,
  buildAuthorizationUrl,
  calculatePKCECodeChallenge,
  discovery,
  fetchUserInfo,
  randomNonce,
  randomPKCECodeVerifier,
  randomState,
  refreshTokenGrant,
  tokenRevocation,
} from 'openid-client'
import { OAuthUserFacingError } from 'dsh-oauth'
import type { OAuthAccount, OAuthCredential, OAuthProviderDriver } from 'dsh-oauth/types'
import { NEWAPI_SCOPES, providerIdFor } from './constants.js'
import { discoverNewApi } from './discovery.js'
import type { NewApiInstanceView } from './types.js'

export interface NewApiOAuthDriverOptions {
  readonly instance: NewApiInstanceView
  readonly authorizationTimeoutMs: number
}

export function createNewApiOAuthDriver(options: NewApiOAuthDriverOptions): OAuthProviderDriver {
  const { instance } = options
  return {
    id: providerIdFor(instance.id),
    displayName: instance.displayName,
    description: `Sign in to ${instance.displayName} and use its New API models.`,
    homepage: instance.issuer,
    locales: {
      zh: { description: `登录 ${instance.displayName} 并使用该站点提供的 New API 模型。` },
      en: { description: `Sign in to ${instance.displayName} and use its New API models.` },
    },
    authorizationTimeoutMs: options.authorizationTimeoutMs,
    async authorize(interaction, signal) {
      try {
        await discoverNewApi(instance.issuer, signal)
        const config = await oidcConfiguration(instance, signal)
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
        const callback = waitForLoopbackCallback(instance.redirectUri, signal)
        interaction.publish({
          kind: 'browser',
          url: authorizationUrl.href,
          message: `Complete sign-in in your browser. The callback must return to ${instance.redirectUri}.`,
          expiresAt: Date.now() + options.authorizationTimeoutMs,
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
        return {
          account: accountFromUserInfo(subject, userInfo),
          credential: credentialFromTokens(tokens, instance.issuer),
        }
      } catch (error: unknown) {
        throw userFacing('newapi_login_failed', error)
      }
    },
    async refresh(credential, signal) {
      try {
        if (credential.refreshToken === undefined) throw new Error('OAuth credential has no refresh token')
        const config = await oidcConfiguration(instance, signal)
        const tokens = await refreshTokenGrant(config, credential.refreshToken)
        return { credential: credentialFromTokens(tokens, instance.issuer, credential.refreshToken) }
      } catch (error: unknown) {
        throw userFacing('newapi_refresh_failed', error)
      }
    },
    async revoke(credential, signal) {
      try {
        const config = await oidcConfiguration(instance, signal)
        await tokenRevocation(config, credential.refreshToken ?? credential.accessToken)
      } catch (error: unknown) {
        throw userFacing('newapi_revoke_failed', error)
      }
    },
  }
}

async function oidcConfiguration(instance: NewApiInstanceView, signal: AbortSignal) {
  return await discovery(
    new URL(instance.issuer),
    instance.clientId,
    { redirect_uris: [instance.redirectUri], token_endpoint_auth_method: 'none' },
    None(),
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

function accountFromUserInfo(subject: string, userInfo: Record<string, unknown>): OAuthAccount {
  const displayName = stringClaim(userInfo, 'name') ?? stringClaim(userInfo, 'preferred_username') ?? subject
  const username = stringClaim(userInfo, 'preferred_username') ?? stringClaim(userInfo, 'email')
  const avatarUrl = stringClaim(userInfo, 'picture')
  return {
    id: subject,
    displayName,
    ...(username === undefined ? {} : { username }),
    ...(avatarUrl === undefined ? {} : { avatarUrl }),
  }
}

function stringClaim(value: Record<string, unknown>, key: string): string | undefined {
  const claim = value[key]
  return typeof claim === 'string' && claim.length > 0 ? claim : undefined
}

function credentialFromTokens(
  tokens: { access_token: string, refresh_token?: string, token_type?: string, expires_in?: number, scope?: string },
  issuer: string,
  previousRefreshToken?: string,
): OAuthCredential {
  const refreshToken = tokens.refresh_token ?? previousRefreshToken
  return {
    schemaVersion: 1,
    accessToken: tokens.access_token,
    ...(refreshToken === undefined ? {} : { refreshToken }),
    ...(tokens.token_type === undefined ? {} : { tokenType: tokens.token_type }),
    ...(tokens.expires_in === undefined ? {} : { expiresAt: Date.now() + tokens.expires_in * 1_000 }),
    ...(tokens.scope === undefined ? {} : { scopes: tokens.scope.split(/\s+/u).filter(Boolean) }),
    data: { issuer },
  }
}

function userFacing(code: string, error: unknown): OAuthUserFacingError {
  const message = (error instanceof Error ? error.message : String(error))
    .replace(/((?:access|refresh|id)_token["'=:\s]+)[^&\s,"'}]+/giu, '$1[redacted]')
    .replace(/(\b(?:code|token|refresh_token|access_token)=)[^&\s]+/giu, '$1[redacted]')
    .slice(0, 1_000)
  return new OAuthUserFacingError(code, message)
}
