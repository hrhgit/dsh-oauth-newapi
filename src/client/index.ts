import type {} from '@deepseek-ai/dsh-api-gateway/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type { OAuthAccountConfigurationOwner } from 'dsh-oauth/client'
import remoteContribution from 'dsh-oauth-newapi/remote'
import { NewApiAccountConfiguration, NewApiProviderManagement, type NewApiClientApi } from './NewApiSettings.js'
import { en, zh, type LocaleKey } from './locales.js'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap { 'settings.oauth.newapi': LocaleKey }
  interface SlotMap {
    /** Compatibility copy of the slots owned and rendered by dsh-oauth. */
    'settings.oauth.provider-management': { kind: 'list'; scope: 'root' }
    'settings.oauth.account-configuration': { kind: 'list'; scope: 'root'; owner: OAuthAccountConfigurationOwner }
  }
}

export const inject = ['slots', 'locale', 'remote']

export async function apply(ctx: ClientContext): Promise<() => Promise<void>> {
  const disposeRemote = await ctx.remote.$mount(remoteContribution)
  const disposeLocale = ctx.locale.register('settings.oauth.newapi', { zh, en })
  const feature = ctx.inject(['remote.newapiOAuth'], (scope: ClientContext) => {
    const t = scope.locale.bind('settings.oauth.newapi')
    const api: NewApiClientApi = {
      snapshot: async () => unwrap(await scope.remote.newapiOAuth.snapshot()),
      addInstance: async input => (unwrap(await scope.remote.newapiOAuth.addInstance(input))).snapshot,
      removeInstance: async instanceId => (unwrap(await scope.remote.newapiOAuth.removeInstance(instanceId))).snapshot,
      selectAccount: async (instanceId, accountId) => (unwrap(await scope.remote.newapiOAuth.selectAccount(instanceId, accountId))).snapshot,
      listGroups: async instanceId => unwrap(await scope.remote.newapiOAuth.listGroups(instanceId)),
      selectGroup: async (instanceId, groupId, groupName) => (unwrap(await scope.remote.newapiOAuth.selectGroup(instanceId, groupId, groupName))).snapshot,
      listTokens: async instanceId => unwrap(await scope.remote.newapiOAuth.listTokens(instanceId)),
      ensureManagedToken: async instanceId => unwrap(await scope.remote.newapiOAuth.ensureManagedToken(instanceId)),
      selectToken: async (instanceId, tokenId, tokenName) => (unwrap(await scope.remote.newapiOAuth.selectToken(instanceId, tokenId, tokenName))).snapshot,
      discoverModels: async instanceId => (unwrap(await scope.remote.newapiOAuth.discoverModels(instanceId))).snapshot,
      saveModels: async (instanceId, models) => (unwrap(await scope.remote.newapiOAuth.saveModels(instanceId, models))).snapshot,
    }
    scope.slots.inject('settings.oauth.provider-management', () => scope.slots.register({
      name: 'settings.oauth.provider-management', id: 'newapi-instances', order: 10, locale: 'settings.oauth.newapi',
    }, () => NewApiProviderManagement({ api, t })))
    scope.slots.inject('settings.oauth.account-configuration', () => scope.slots.register({
      name: 'settings.oauth.account-configuration', id: 'newapi-account', order: 10, locale: 'settings.oauth.newapi',
    }, owner => owner.provider.id.startsWith('newapi.') ? NewApiAccountConfiguration({ ...owner, api, t }) : null))
    return () => undefined
  })
  return async () => { await feature.dispose(); disposeLocale(); await disposeRemote() }
}

function unwrap<T>(result: { ok: true; value: T } | { ok: false; error: { code: string; message: string } }): T {
  if (result.ok) return result.value
  throw new Error(`${result.error.code}: ${result.error.message}`)
}

export { NewApiAccountConfiguration, NewApiProviderManagement } from './NewApiSettings.js'
