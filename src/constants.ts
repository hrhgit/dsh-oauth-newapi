export const NEWAPI_PROVIDER_PREFIX = 'newapi.'
export const NEWAPI_TOKEN_ID_HEADER = 'New-Api-Token-Id'
export const NEWAPI_SCOPES = [
  'openid',
  'profile',
  'offline_access',
  'newapi:groups.read',
  'newapi:tokens.read',
  'newapi:tokens.create',
  'newapi:inference',
] as const

export const DEFAULT_REDIRECT_URI = 'http://127.0.0.1:11456/oauth/callback'
export const DEFAULT_AUTHORIZATION_TIMEOUT_MS = 900_000
export const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 300_000
export const DEFAULT_CONTEXT_WINDOW = 262_144
export const DEFAULT_MAX_TOKENS = 32_768

export function providerIdFor(instanceId: string): string {
  return `${NEWAPI_PROVIDER_PREFIX}${instanceId}`
}

export function instanceIdFromProvider(providerId: string): string | undefined {
  return providerId.startsWith(NEWAPI_PROVIDER_PREFIX) ? providerId.slice(NEWAPI_PROVIDER_PREFIX.length) : undefined
}
