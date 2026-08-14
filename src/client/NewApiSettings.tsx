import { Plus, RefreshCw, Save, Settings2, Trash2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import type { OAuthAccountConfigurationOwner, OAuthProviderActionsOwner } from 'dsh-oauth/client'
import { DEFAULT_REDIRECT_URI, instanceIdFromProvider } from '../constants.js'
import type { NewApiDiscoveredModel, NewApiGroup, NewApiInstanceInput, NewApiProtocol, NewApiSnapshot, NewApiTokenSummary } from '../types.js'
import { suggestInstanceId } from './instance-id.js'
import type { LocaleKey } from './locales.js'
import { usePersistedString } from './persistence.js'
import css from './NewApiSettings.module.css'

const DRAFT_ID = 'dsh.oauth.newapi.instanceDraft.id.v1'
const DRAFT_NAME = 'dsh.oauth.newapi.instanceDraft.name.v1'
const DRAFT_ISSUER = 'dsh.oauth.newapi.instanceDraft.issuer.v1'

export interface NewApiClientApi {
  snapshot(): Promise<NewApiSnapshot>
  addInstance(input: NewApiInstanceInput): Promise<NewApiSnapshot>
  removeInstance(instanceId: string): Promise<NewApiSnapshot>
  selectAccount(instanceId: string, accountId: string | null): Promise<NewApiSnapshot>
  listGroups(instanceId: string): Promise<{ groups: readonly NewApiGroup[]; snapshot: NewApiSnapshot }>
  selectGroup(instanceId: string, groupId: string, groupName: string): Promise<NewApiSnapshot>
  listTokens(instanceId: string): Promise<{ tokens: readonly NewApiTokenSummary[]; snapshot: NewApiSnapshot }>
  ensureManagedToken(instanceId: string): Promise<{ token: NewApiTokenSummary; snapshot: NewApiSnapshot }>
  selectToken(instanceId: string, tokenId: string, tokenName: string): Promise<NewApiSnapshot>
  discoverModels(instanceId: string): Promise<NewApiSnapshot>
  saveModels(instanceId: string, models: readonly { id: string; name: string; protocol: NewApiProtocol; contextWindow?: number; maxTokens?: number; inputModalities?: readonly ('text' | 'image')[] }[]): Promise<NewApiSnapshot>
}

type CommonProps = { readonly api: NewApiClientApi; readonly t: (key: LocaleKey) => string }

export function NewApiProviderManagement({ api, t }: CommonProps): ReactNode {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const [id, setId] = usePersistedString(DRAFT_ID)
  const [displayName, setDisplayName] = usePersistedString(DRAFT_NAME)
  const [issuer, setIssuer] = usePersistedString(DRAFT_ISSUER)
  const [clientId, setClientId] = usePersistedString('dsh.oauth.newapi.instanceDraft.clientId.v1')
  const [redirectUri, setRedirectUri] = usePersistedString('dsh.oauth.newapi.instanceDraft.redirectUri.v1')
  const [idTouched, setIdTouched] = useState(() => {
    const storedId = readDraft(DRAFT_ID)
    return storedId.length > 0 && storedId !== suggestInstanceId(readDraft(DRAFT_NAME), readDraft(DRAFT_ISSUER))
  })
  useEffect(() => {
    if (clientId.trim().length === 0 && redirectUri === DEFAULT_REDIRECT_URI) setRedirectUri('')
  }, [clientId, redirectUri, setRedirectUri])
  useEffect(() => {
    if (idTouched) return
    const suggested = suggestInstanceId(displayName, issuer)
    if (id !== suggested) setId(suggested)
  }, [displayName, id, idTouched, issuer, setId])
  const resetDraft = (): void => {
    setId('')
    setDisplayName('')
    setIssuer('')
    setClientId('')
    setRedirectUri('')
    setIdTouched(false)
  }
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
      .then(() => {
        resetDraft()
        setOpen(false)
      }, reason => setError(messageOf(reason)))
      .finally(() => setBusy(false))
  }
  if (!open) {
    return <button type="button" className={css.addCard} onClick={() => { setOpen(true); setError(null) }}>
      <Plus size={16} aria-hidden="true" />{t('addSite')}
    </button>
  }
  return <section className={css.addForm}>
    <label className={css.field}>{t('displayName')}<input className={css.input} value={displayName} onChange={event => setDisplayName(event.target.value)} /></label>
    <label className={css.field}>{t('issuer')}<input className={css.input} type="url" value={issuer} onChange={event => setIssuer(event.target.value)} placeholder="https://newapi.example" /></label>
    <details className={css.advanced}>
      <summary><Settings2 size={15} />{t('advancedSettings')}</summary>
      <div className={css.advancedGrid}>
        <label className={css.field}>{t('instanceId')}<input className={css.input} value={id} onChange={event => { setIdTouched(true); setId(event.target.value) }} /></label>
        <label className={css.field}>{t('clientId')}<input className={css.input} value={clientId} onChange={event => setClientId(event.target.value)} /></label>
        <label className={css.field}>{t('redirectUri')}<input className={css.input} type="url" value={redirectUri} onChange={event => setRedirectUri(event.target.value)} placeholder={DEFAULT_REDIRECT_URI} /></label>
      </div>
    </details>
    <div className={css.formActions}>
      <button type="button" className={css.ghost} disabled={busy} onClick={() => { setOpen(false); setError(null) }}>{t('cancelAdd')}</button>
      <button type="button" className={css.primary} disabled={busy || !id.trim() || !displayName.trim() || !issuer.trim()} onClick={submit}><Plus size={15} />{t('add')}</button>
    </div>
    {error && <p className={css.error}>{error}</p>}
  </section>
}

export function NewApiProviderActions({ api, t, provider }: CommonProps & OAuthProviderActionsOwner): ReactNode {
  const instanceId = instanceIdFromProvider(provider.id)
  const [snapshot, setSnapshot] = useState<NewApiSnapshot | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (instanceId === undefined) return
    let current = true
    void api.snapshot().then(next => { if (current) setSnapshot(next) }, () => {})
    return () => { current = false }
  }, [api, instanceId])
  if (instanceId === undefined || snapshot === null) return null
  const instance = snapshot.instances.find(item => item.id === instanceId)
  if (instance === undefined || instance.readOnly) return null
  return <button type="button" className={css.dangerIcon} title={t('remove')} aria-label={`${t('remove')}: ${instance.displayName}`} disabled={busy} onClick={() => {
    setBusy(true)
    void api.removeInstance(instance.id).then(setSnapshot).finally(() => setBusy(false))
  }}><Trash2 size={15} aria-hidden="true" /></button>
}

export function NewApiAccountConfiguration({ api, t, provider, account }: CommonProps & OAuthAccountConfigurationOwner): ReactNode {
  const instanceId = instanceIdFromProvider(provider.id)
  const [snapshot, setSnapshot] = useState<NewApiSnapshot | null>(null)
  const [groups, setGroups] = useState<readonly NewApiGroup[]>([])
  const [tokens, setTokens] = useState<readonly NewApiTokenSummary[]>([])
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [protocol, setProtocol] = useState<NewApiProtocol>('openai-responses')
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
  }, [account.id, api, instanceId])
  useEffect(() => {
    if (instanceId === undefined || configuration?.accountId !== account.id) { setGroups([]); return }
    let current = true
    void api.listGroups(instanceId).then(result => { if (current) { setGroups(result.groups); setSnapshot(result.snapshot) } }, reason => { if (current) setError(messageOf(reason)) })
    return () => { current = false }
  }, [account.id, api, configuration?.accountId, instanceId])
  useEffect(() => {
    if (instanceId === undefined || configuration?.groupId === null || configuration?.groupId === undefined) { setTokens([]); return }
    let current = true
    void api.listTokens(instanceId).then(result => { if (current) { setTokens(result.tokens); setSnapshot(result.snapshot) } }, reason => { if (current) setError(messageOf(reason)) })
    return () => { current = false }
  }, [api, configuration?.groupId, instanceId])
  useEffect(() => { if (configuration) setSelected(new Set(configuration.selectedModels.map(model => model.id))) }, [configuration?.updatedAt])

  if (instanceId === undefined) return null
  if (snapshot === null || configuration === undefined) return <div className={css.configuration}><p className={css.note}>{error ?? t('accountSync')}</p></div>
  if (configuration.accountId !== account.id) return <div className={css.configuration}><p className={css.note}>{t('inactiveAccount')}</p><button type="button" className={css.primary} disabled={busy !== null} onClick={() => run('account', () => api.selectAccount(instanceId, account.id))}>{t('useAccount')}</button></div>
  const normalized = query.trim().toLocaleLowerCase()
  const models = configuration.discovery.models.filter(model => normalized === '' || `${model.id} ${model.name}`.toLocaleLowerCase().includes(normalized))
  const save = (): void => {
    const source = configuration.discovery.models.filter(model => selected.has(model.id)).map(model => ({ ...model, protocol }))
    run('save', () => api.saveModels(instanceId, source))
  }
  const groupField = `newapi-group-${instanceId}`
  const tokenField = `newapi-token-${instanceId}`
  return <div className={css.configuration}>
    <div className={css.row}>
      <label className={css.rowLabel} htmlFor={groupField}>{t('group')}</label>
      <select id={groupField} className={css.select} value={configuration.groupId ?? ''} disabled={busy !== null} onChange={event => { const group = groups.find(item => item.id === event.target.value); if (group) run('group', () => api.selectGroup(instanceId, group.id, group.name)) }}>
        <option value="">{t('selectGroup')}</option>
        {groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
      </select>
    </div>
    {configuration.groupId ? <div className={css.row}>
      <label className={css.rowLabel} htmlFor={tokenField}>{t('token')}</label>
      <div className={css.rowControl}>
        <select id={tokenField} className={css.select} value={configuration.tokenId ?? ''} disabled={busy !== null} onChange={event => { const token = tokens.find(item => item.id === event.target.value); if (token) run('token', () => api.selectToken(instanceId, token.id, token.name)) }}>
          <option value="">{t('selectToken')}</option>
          {tokens.filter(item => item.enabled).map(token => <option key={token.id} value={token.id}>{token.name}</option>)}
        </select>
        <button type="button" className={css.ghost} disabled={busy !== null} onClick={() => run('managed', async () => (await api.ensureManagedToken(instanceId)).snapshot)}>{t('managedToken')}</button>
      </div>
    </div> : null}
    {configuration.tokenId ? <details className={css.modelsPanel}>
      <summary><span>{t('models')}</span><small>{t('selectedCount')} {selected.size}</small></summary>
      <div className={css.modelHeader}>
        <div className={css.actions}>
          <button type="button" className={css.iconButton} title={t('refreshModels')} disabled={busy !== null} onClick={() => run('refresh', () => api.discoverModels(instanceId))}><RefreshCw size={15} /></button>
          <button type="button" className={css.primary} disabled={busy !== null} onClick={save}><Save size={15} />{t('saveModels')}</button>
        </div>
      </div>
      {configuration.discovery.phase === 'never' && <p className={css.note}>{t('neverFetched')}</p>}
      {configuration.discovery.phase === 'stale' && <p className={css.warning}>{t('stale')}</p>}
      {configuration.discovery.lastSuccessAt && <p className={css.note}>{t('lastFetched')}: {new Date(configuration.discovery.lastSuccessAt).toLocaleString()}</p>}
      <div className={css.modelTools}>
        <input className={css.input} type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={t('searchModels')} />
        <select className={css.select} value={protocol} onChange={event => setProtocol(event.target.value as NewApiProtocol)}>
          <option value="openai-responses">Responses</option>
          <option value="openai-completions">Chat Completions</option>
        </select>
      </div>
      {models.length === 0 ? <p className={css.note}>{t('emptyModels')}</p> : <ul className={css.models}>{models.map(model => <ModelRow key={model.id} model={model} checked={selected.has(model.id)} onChange={checked => setSelected(previous => { const next = new Set(previous); if (checked) next.add(model.id); else next.delete(model.id); return next })} />)}</ul>}
    </details> : null}
    {(error ?? configuration.discovery.errorMessage) && <p className={css.error}>{error ?? configuration.discovery.errorMessage}</p>}
  </div>
}

function ModelRow({ model, checked, onChange }: { model: NewApiDiscoveredModel; checked: boolean; onChange(value: boolean): void }): ReactNode {
  return <li><label><input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} /><span><strong>{model.name}</strong><small>{model.id}</small></span></label><span>{model.protocol ?? 'auto'}</span></li>
}

function readDraft(key: string): string {
  try { return window.localStorage.getItem(key) ?? '' } catch { return '' }
}

function messageOf(reason: unknown): string { return reason instanceof Error ? reason.message : String(reason) }
