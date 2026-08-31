import { z } from 'zod'
import { NewApiService } from './service.js'

export type * from './types.js'
export { buildNewApiProfile, createNewApiAdapter } from './adapter.js'
export { discoverNewApi } from './discovery.js'
export { NewApiResourceClient } from './newapi-client.js'
export { createNewApiAuthorizationFlow, credentialKeyForNewApi } from './oauth-driver.js'
export { NewApiService } from './service.js'
export { NewApiStateStore } from './store.js'
export {
  NEWAPI_PROVIDER_PREFIX,
  NEWAPI_SCOPES,
  NEWAPI_TOKEN_ID_HEADER,
  instanceIdFromProvider,
  providerIdFor,
} from './constants.js'

const instance = z.object({
  id: z.string().regex(/^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/u),
  displayName: z.string().min(1),
  issuer: z.url(),
  clientId: z.string().min(1).optional(),
  redirectUri: z.url().optional(),
  enabled: z.boolean().default(true),
}).readonly()
const ConfigObject = z.object({
  instances: z.array(instance).readonly().default([]),
  dshHome: z.string().min(1).optional(),
  statePath: z.string().min(1).optional(),
  authorizationTimeoutMs: z.number().int().min(1_000).max(3_600_000).default(900_000),
})
export const Config = z.preprocess(value => value ?? {}, ConfigObject)
export type Config = z.input<typeof ConfigObject>

NewApiService.Config = Config

export default NewApiService
