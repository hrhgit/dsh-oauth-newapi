import type {} from '@deepseek-ai/dsh-api-gateway/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import remoteContribution from 'dsh-oauth-newapi/remote'
import { type NewApiClientApi } from './NewApiSettings.js'
import { en, zh, type LocaleKey } from './locales.js'
import type {} from './model-entry-contract.js'
import { registerNewApiModelEntrySlots } from './model-entry-slots.js'
import {
  NEWAPI_ENTRY_SOURCE_ID,
  NewApiModelEntrySource,
} from './model-entry-source.js'
import type { NewApiSnapshot } from '../types.js'

declare module '@deepseek-ai/dsh-client-ui-slots' { interface LocaleNamespaceMap { 'settings.oauth.newapi': LocaleKey } }

export const inject = ['slots', 'locale', 'remote', 'modelEntryRegistry']

export async function apply(ctx: ClientContext): Promise<() => Promise<void>> {
  const disposeRemote = await ctx.remote.$mount(remoteContribution)
  let disposeLocale: (() => void) | undefined
  let disposeSource: (() => void) | undefined
  let disposeEntries: (() => void) | undefined
  let publishSnapshot = (_snapshot: NewApiSnapshot): void => undefined
  let disposed = false

  const dispose = async (): Promise<void> => {
    if (disposed) return
    disposed = true
    publishSnapshot = () => undefined
    const errors: unknown[] = []
    for (const release of [disposeEntries, disposeSource, disposeLocale]) {
      if (release === undefined) continue
      try { release() } catch (error) { errors.push(error) }
    }
    try { await disposeRemote() } catch (error) { errors.push(error) }
    if (errors.length === 1) throw errors[0]
    if (errors.length > 1) throw new AggregateError(errors, 'Failed to dispose New API client contribution')
  }

  try {
    disposeLocale = ctx.locale.register('settings.oauth.newapi', { zh, en })
    const newApiRemote = ctx.get('remote.newapiOAuth') as typeof ctx.remote.newapiOAuth | undefined
    if (newApiRemote === undefined) throw new Error('dsh-oauth-newapi: mounted remote.newapiOAuth is unavailable')
    const t = ctx.locale.bind('settings.oauth.newapi')
    const accept = (snapshot: NewApiSnapshot): NewApiSnapshot => {
      publishSnapshot(snapshot)
      return snapshot
    }
    const changed = async (snapshot: NewApiSnapshot): Promise<NewApiSnapshot> => {
      accept(snapshot)
      await ctx.modelEntryRegistry.refresh(NEWAPI_ENTRY_SOURCE_ID)
      return snapshot
    }
    const api: NewApiClientApi = {
      snapshot: async () => accept(unwrap(await newApiRemote.snapshot())),
      addInstance: async input => await changed((unwrap(await newApiRemote.addInstance(input))).snapshot),
      removeInstance: async instanceId => await changed((unwrap(await newApiRemote.removeInstance(instanceId))).snapshot),
      startLogin: async instanceId => {
        const result = unwrap(await newApiRemote.startLogin(instanceId))
        accept(result.snapshot)
        return result
      },
      cancelLogin: async instanceId => await changed(unwrap(await newApiRemote.cancelLogin(instanceId))),
      selectAccount: async (instanceId, accountId) => await changed((unwrap(await newApiRemote.selectAccount(instanceId, accountId))).snapshot),
      listGroups: async instanceId => {
        const result = unwrap(await newApiRemote.listGroups(instanceId))
        accept(result.snapshot)
        return result
      },
      selectGroup: async (instanceId, groupId, groupName) => await changed((unwrap(await newApiRemote.selectGroup(instanceId, groupId, groupName))).snapshot),
      listTokens: async instanceId => {
        const result = unwrap(await newApiRemote.listTokens(instanceId))
        accept(result.snapshot)
        return result
      },
      ensureManagedToken: async instanceId => {
        const result = unwrap(await newApiRemote.ensureManagedToken(instanceId))
        await changed(result.snapshot)
        return result
      },
      selectToken: async (instanceId, tokenId, tokenName) => await changed((unwrap(await newApiRemote.selectToken(instanceId, tokenId, tokenName))).snapshot),
      discoverModels: async instanceId => await changed((unwrap(await newApiRemote.discoverModels(instanceId))).snapshot),
      saveModels: async (instanceId, models) => await changed((unwrap(await newApiRemote.saveModels(instanceId, models))).snapshot),
    }
    const source = new NewApiModelEntrySource(api, () => t('addOAuthSite'))
    publishSnapshot = snapshot => { source.accept(snapshot) }
    disposeSource = ctx.effect(
      () => ctx.modelEntryRegistry.register(source),
      'dsh-oauth-newapi: model entry source',
    )
    void source.refresh().catch(() => undefined)
    disposeEntries = registerNewApiModelEntrySlots(ctx, { api, t })
    return dispose
  } catch (error) {
    try {
      await dispose()
    } catch (disposeError) {
      throw new AggregateError([error, disposeError], 'Failed to initialize New API client contribution')
    }
    throw error
  }
}

function unwrap<T>(result: { ok: true; value: T } | { ok: false; error: { code: string; message: string } }): T {
  if (result.ok) return result.value
  throw new Error(`${result.error.code}: ${result.error.message}`)
}

export { NewApiAccountConfiguration, NewApiProviderManagement } from './NewApiSettings.js'
export { NewApiModelEntrySource, NEWAPI_ENTRY_SOURCE_ID } from './model-entry-source.js'
