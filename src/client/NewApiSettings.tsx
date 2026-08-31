import { Plus, RefreshCw, Save, Settings2, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { DEFAULT_REDIRECT_URI, instanceIdFromProvider } from '../constants.js'
import type { NewApiDiscoveredModel, NewApiGroup, NewApiInstanceInput, NewApiProtocol, NewApiSnapshot, NewApiTokenSummary } from '../types.js'
import type { LocaleKey } from './locales.js'
import type {} from './model-entry-contract.js'
import { usePersistedProtocol, usePersistedString } from './persistence.js'
import css from './NewApiSettings.module.css'

export interface NewApiClientApi {
  snapshot(): Promise<NewApiSnapshot>
  addInstance(input: NewApiInstanceInput): Promise<NewApiSnapshot>
  removeInstance(instanceId: string): Promise<NewApiSnapshot>
  startLogin(instanceId: string): Promise<{ readonly url: string; readonly snapshot: NewApiSnapshot }>
  cancelLogin(instanceId: string): Promise<NewApiSnapshot>
  selectAccount(instanceId: string, accountId: string | null): Promise<NewApiSnapshot>
  listGroups(instanceId: string): Promise<{ groups: readonly NewApiGroup[]; snapshot: NewApiSnapshot }>
  selectGroup(instanceId: string, groupId: string, groupName: string): Promise<NewApiSnapshot>
  listTokens(instanceId: string): Promise<{ tokens: readonly NewApiTokenSummary[]; snapshot: NewApiSnapshot }>
  ensureManagedToken(instanceId: string): Promise<{ token: NewApiTokenSummary; snapshot: NewApiSnapshot }>
  selectToken(instanceId: string, tokenId: string, tokenName: string): Promise<NewApiSnapshot>
  discoverModels(instanceId: string): Promise<NewApiSnapshot>
  saveModels(instanceId: string, models: readonly { id: string; name: string; protocol: NewApiProtocol; contextWindow?: number; maxTokens?: number; inputModalities?: readonly ('text' | 'image')[] }[]): Promise<NewApiSnapshot>
}

export type NewApiEntryInjected = { readonly api: NewApiClientApi; readonly t: (key: LocaleKey) => string }
type CommonProps = NewApiEntryInjected
interface NewApiAccountConfigurationOwner {
  readonly provider: { readonly id: string }
  readonly account?: { readonly id: string }
}

export function NewApiManagementEntry(
  props: PropsRuntime<'settings.modelCenter.entry'> & NewApiEntryInjected,
): ReactNode {
  return <NewApiProviderManagement api={props.api} t={props.t} />
}

export function NewApiAccountEntry(
  props: PropsRuntime<'settings.modelCenter.entry'> & NewApiEntryInjected,
): ReactNode {
  const providerId = props.providerIds[0]
  if (providerId === undefined) return null
  return <NewApiAccountConfiguration api={props.api} t={props.t} provider={{ id: providerId }} />
}

export function NewApiProviderManagement({ api, t }: CommonProps): ReactNode {
  const [snapshot, setSnapshot] = useState<NewApiSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [pollingInstance, setPollingInstance] = useState<string | null>(null)
  const [pendingLogin, setPendingLogin] = useState<{ readonly instanceId: string; readonly url: string } | null>(null)
  const [id, setId] = usePersistedString('dsh.oauth.newapi.instanceDraft.id.v1')
  const [displayName, setDisplayName] = usePersistedString('dsh.oauth.newapi.instanceDraft.name.v1')
  const [issuer, setIssuer] = usePersistedString('dsh.oauth.newapi.instanceDraft.issuer.v1')
  const [clientId, setClientId] = usePersistedString('dsh.oauth.newapi.instanceDraft.clientId.v1')
  const [redirectUri, setRedirectUri] = usePersistedString('dsh.oauth.newapi.instanceDraft.redirectUri.v1')
  const load = useCallback(() => { void api.snapshot().then(setSnapshot, reason => setError(messageOf(reason))) }, [api])
  useEffect(load, [load])
  useEffect(() => {
    if (clientId.trim().length === 0 && redirectUri === DEFAULT_REDIRECT_URI) setRedirectUri('')
  }, [clientId, redirectUri, setRedirectUri])
  useEffect(() => {
    if (pollingInstance === null) return
    let active = true
    let attempts = 0
    let timer: number | undefined
    const poll = (): void => {
      attempts += 1
      void api.snapshot().then(next => {
        if (!active) return
        setSnapshot(next)
        const signedIn = next.accounts.some(item => item.instanceId === pollingInstance && item.accountId !== null)
        if (signedIn || attempts >= 60) {
          setPollingInstance(null)
          return
        }
        timer = window.setTimeout(poll, 2_000)
      }, reason => {
        if (!active) return
        setError(messageOf(reason))
        if (attempts >= 60) {
          setPollingInstance(null)
          return
        }
        timer = window.setTimeout(poll, 2_000)
      })
    }
    timer = window.setTimeout(poll, 2_000)
    return () => {
      active = false
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [api, pollingInstance])
  const submit = (): void => {
    setBusy(true); setError(null)
    const normalizedClientId = clientId.trim()
    const normalizedRedirectUri = redirectUri.trim()
    void api.addInstance({
      id: id.trim(),
      displayName: displayName.trim(),
      issuer: issuer.trim(),
      ...(normalizedClientId.length === 0 ? {} : { clientId: normalizedClientId }),
      ...(normalizedRedirectUri.length === 0 ? {} : { redirectUri: normalizedRedirectUri }),
    })
      .then(next => {
        setSnapshot(next)
        setId('')
        setDisplayName('')
        setIssuer('')
        setClientId('')
        setRedirectUri('')
      }, reason => setError(messageOf(reason)))
      .finally(() => setBusy(false))
  }
  const login = (instanceId: string): void => {
    const popup = window.open('about:blank', '_blank')
    if (popup !== null) popup.opener = null
    setBusy(true); setError(null)
    void api.startLogin(instanceId).then(result => {
      setSnapshot(result.snapshot)
      if (popup === null || popup.closed) {
        setPendingLogin({ instanceId, url: result.url })
        setError(t('popupBlocked'))
      } else {
        popup.location.replace(result.url)
        setPendingLogin(null)
      }
      setPollingInstance(instanceId)
    }, reason => {
      popup?.close()
      setError(messageOf(reason))
    }).finally(() => setBusy(false))
  }
  return <section className={css.panel}>
    <header><div><h4>{t('instances')}</h4><p className={css.note}>{t('managementHint')}</p></div></header>
    {snapshot === null ? <p>{error ?? t('loading')}</p> : snapshot.instances.length === 0 ? <p>{t('noInstances')}</p> : <ul className={css.instanceList}>{snapshot.instances.map(instance => <li key={instance.id}>
      <div><strong>{instance.displayName}</strong><span>{instance.issuer}</span><small>{instance.id}{instance.readOnly ? ` · ${t('configured')}` : ''}</small></div>
      <div className={css.instanceActions}>
        <button type="button" className={css.textButton} disabled={busy || pendingLogin?.instanceId === instance.id} onClick={() => { login(instance.id) }}>{t('login')}</button>
        {pendingLogin?.instanceId === instance.id ? <a className={css.textButton} href={pendingLogin.url} target="_blank" rel="noopener noreferrer" onClick={() => { setPendingLogin(null); setError(null) }}>{t('continueLogin')}</a> : null}
        {!instance.readOnly && <button type="button" className={css.iconButton} title={t('remove')} onClick={() => { setBusy(true); void api.removeInstance(instance.id).then(setSnapshot, reason => setError(messageOf(reason))).finally(() => setBusy(false)) }}><Trash2 size={15} /></button>}
      </div>
    </li>)}</ul>}
    <div className={css.formGrid}>
      <label>{t('instanceId')}<input value={id} onChange={event => setId(event.target.value)} /></label>
      <label>{t('displayName')}<input value={displayName} onChange={event => setDisplayName(event.target.value)} /></label>
      <label>{t('issuer')}<input type="url" value={issuer} onChange={event => setIssuer(event.target.value)} placeholder="https://newapi.example" /></label>
      <details className={css.advanced}>
        <summary><Settings2 size={15} />{t('advancedSettings')}</summary>
        <div className={css.advancedGrid}>
          <label>{t('clientId')}<input value={clientId} onChange={event => setClientId(event.target.value)} /></label>
          <label>{t('redirectUri')}<input type="url" value={redirectUri} onChange={event => setRedirectUri(event.target.value)} placeholder={DEFAULT_REDIRECT_URI} /></label>
        </div>
      </details>
      <button type="button" className={css.primary} disabled={busy || !id.trim() || !displayName.trim() || !issuer.trim()} onClick={submit}><Plus size={15} />{t('add')}</button>
    </div>
    {error && <p className={css.error}>{error}</p>}
  </section>
}

export function NewApiAccountConfiguration({ api, t, provider, account }: CommonProps & NewApiAccountConfigurationOwner): ReactNode {
  const instanceId = instanceIdFromProvider(provider.id)
  const [snapshot, setSnapshot] = useState<NewApiSnapshot | null>(null)
  const [groups, setGroups] = useState<readonly NewApiGroup[]>([])
  const [tokens, setTokens] = useState<readonly NewApiTokenSummary[]>([])
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const selectionDirty = useRef(false)
  const [protocol, setProtocol] = usePersistedProtocol(`dsh.oauth.newapi.models.${instanceId ?? 'unknown'}.protocol.v1`)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = usePersistedString(`dsh.oauth.newapi.models.${instanceId ?? 'unknown'}.search.v1`)
  const configuration = snapshot?.accounts.find(item => item.instanceId === instanceId)

  const run = (key: string, action: () => Promise<NewApiSnapshot>): void => {
    setBusy(key); setError(null)
    void action().then(setSnapshot, reason => setError(messageOf(reason))).finally(() => setBusy(null))
  }
  useEffect(() => {
    if (instanceId === undefined) return
    let current = true
	void api.snapshot().then(initial => { if (current) setSnapshot(initial) }, reason => { if (current) setError(messageOf(reason)) })
    return () => { current = false }
  }, [account?.id, api, instanceId])
  useEffect(() => {
	if (instanceId === undefined || configuration?.accountId === null || configuration === undefined) { setGroups([]); return }
	let current = true
	void api.listGroups(instanceId).then(result => { if (current) { setGroups(result.groups); setSnapshot(result.snapshot) } }, reason => { if (current) setError(messageOf(reason)) })
	return () => { current = false }
  }, [account?.id, api, configuration?.accountId, instanceId])
  useEffect(() => {
    if (instanceId === undefined || configuration?.groupId === null || configuration?.groupId === undefined) { setTokens([]); return }
    let current = true
    void api.listTokens(instanceId).then(result => { if (current) { setTokens(result.tokens); setSnapshot(result.snapshot) } }, reason => { if (current) setError(messageOf(reason)) })
    return () => { current = false }
  }, [api, configuration?.groupId, instanceId])
  useEffect(() => {
    if (configuration !== undefined && !selectionDirty.current) {
      setSelected(new Set(configuration.selectedModels.map(model => model.id)))
    }
  }, [configuration?.updatedAt])

  if (instanceId === undefined) return null
  if (snapshot === null || configuration === undefined) return <div className={css.configuration}><p>{error ?? t('accountSync')}</p></div>
  if (account !== undefined && configuration.accountId !== account.id) return <div className={css.configuration}><p className={css.note}>{t('inactiveAccount')}</p><button type="button" className={css.primary} disabled={busy !== null} onClick={() => run('account', () => api.selectAccount(instanceId, account.id))}>{t('useAccount')}</button></div>
  const normalized = query.trim().toLocaleLowerCase()
  const models = configuration.discovery.models.filter(model => normalized === '' || `${model.id} ${model.name}`.toLocaleLowerCase().includes(normalized))
  const save = (): void => {
    const source = configuration.discovery.models.filter(model => selected.has(model.id)).map(model => ({ ...model, protocol }))
    setBusy('save'); setError(null)
    void api.saveModels(instanceId, source).then(next => {
      selectionDirty.current = false
      setSnapshot(next)
      setSelected(new Set(source.map(model => model.id)))
    }, reason => setError(messageOf(reason))).finally(() => setBusy(null))
  }
  return <div className={css.configuration}>
    <p className={css.note}>{t('activeAccount')}: {configuration.accountId}</p>
    <div className={css.step}><label>{t('group')}<select value={configuration.groupId ?? ''} disabled={busy !== null} onChange={event => { const group = groups.find(item => item.id === event.target.value); if (group) run('group', () => api.selectGroup(instanceId, group.id, group.name)) }}><option value="">{t('selectGroup')}</option>{groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}</select></label></div>
    <div className={css.step}><label>{t('token')}<select value={configuration.tokenId ?? ''} disabled={!configuration.groupId || busy !== null} onChange={event => { const token = tokens.find(item => item.id === event.target.value); if (token) run('token', () => api.selectToken(instanceId, token.id, token.name)) }}><option value="">{t('selectToken')}</option>{tokens.filter(item => item.enabled).map(token => <option key={token.id} value={token.id}>{token.name}</option>)}</select></label><button type="button" disabled={!configuration.groupId || busy !== null} onClick={() => run('managed', async () => (await api.ensureManagedToken(instanceId)).snapshot)}>{t('managedToken')}</button></div>
    <div className={css.modelHeader}><div><strong>{t('models')}</strong><small>{t('selectedCount')}: {selected.size}</small></div><div className={css.actions}><button type="button" className={css.iconButton} title={t('refreshModels')} disabled={!configuration.tokenId || busy !== null} onClick={() => run('refresh', () => api.discoverModels(instanceId))}><RefreshCw size={15} /></button><button type="button" className={css.primary} disabled={!configuration.tokenId || busy !== null} onClick={save}><Save size={15} />{t('saveModels')}</button></div></div>
    {configuration.discovery.phase === 'never' && <p className={css.note}>{t('neverFetched')}</p>}
    {configuration.discovery.phase === 'stale' && <p className={css.warning}>{t('stale')}</p>}
    {configuration.discovery.lastSuccessAt && <p className={css.note}>{t('lastFetched')}: {new Date(configuration.discovery.lastSuccessAt).toLocaleString()}</p>}
    <div className={css.modelTools}><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={t('searchModels')} /><select value={protocol} onChange={event => setProtocol(event.target.value as NewApiProtocol)}><option value="openai-responses">Responses</option><option value="openai-completions">Chat Completions</option></select></div>
    {models.length === 0 ? <p>{t('emptyModels')}</p> : <ul className={css.models}>{models.map(model => <ModelRow key={model.id} model={model} checked={selected.has(model.id)} onChange={checked => { selectionDirty.current = true; setSelected(previous => { const next = new Set(previous); if (checked) next.add(model.id); else next.delete(model.id); return next }) }} />)}</ul>}
    {(error ?? configuration.discovery.errorMessage) && <p className={css.error}>{error ?? configuration.discovery.errorMessage}</p>}
  </div>
}

function ModelRow({ model, checked, onChange }: { model: NewApiDiscoveredModel; checked: boolean; onChange(value: boolean): void }): ReactNode {
  return <li><label><input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} /><span><strong>{model.name}</strong><small>{model.id}</small></span></label><span>{model.protocol ?? 'auto'}</span></li>
}

function messageOf(reason: unknown): string { return reason instanceof Error ? reason.message : String(reason) }
