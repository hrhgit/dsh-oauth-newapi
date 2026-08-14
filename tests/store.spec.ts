import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_REDIRECT_URI } from '../src/constants.js'
import { NewApiStateStore } from '../src/store.js'

const directories: string[] = []

afterEach(async () => {
  await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true })))
})

async function store(configured = [{
  id: 'shared', displayName: 'Configured', issuer: 'https://configured.example', clientId: 'configured-client',
}]) {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-newapi-store-'))
  directories.push(directory)
  return new NewApiStateStore(join(directory, 'state.json'), configured)
}

describe('NewApiStateStore', () => {
  it('uses the configurable loopback callback default for user instances', async () => {
    const state = await store([])
    await state.addUserInstance({ id: 'shared', displayName: 'User', issuer: 'https://user.example', clientId: 'user-client' })
    expect((await state.snapshot()).instances[0]?.redirectUri).toBe(DEFAULT_REDIRECT_URI)
  })

  it('lets configured instances override user instances with the same id', async () => {
    const state = await store([])
    await state.addUserInstance({ id: 'shared', displayName: 'User', issuer: 'https://user.example', clientId: 'user-client' })
    const configured = new NewApiStateStore(state.path, [{
      id: 'shared', displayName: 'Configured', issuer: 'https://configured.example', clientId: 'configured-client',
    }])
    expect((await configured.snapshot()).instances).toEqual([expect.objectContaining({
      id: 'shared', displayName: 'Configured', source: 'configured', readOnly: true,
    })])
  })

  it('persists the automatic-attempt fence before discovery completes', async () => {
    const state = await store()
    await state.configureAccount('shared', 'account-1')
    await state.selectGroup('shared', 'group-1', 'Group 1')
    await state.selectToken('shared', 'token-1', 'Token 1')
    const began = await state.beginDiscovery('shared', true)
    expect(began.discovery.autoAttemptedAt).toBeTypeOf('number')
    await expect(state.beginDiscovery('shared', true)).rejects.toThrow('already attempted')
  })

  it('keeps the last successful model list when a manual refresh fails', async () => {
    const state = await store()
    await state.configureAccount('shared', 'account-1')
    await state.selectGroup('shared', 'group-1', 'Group 1')
    await state.selectToken('shared', 'token-1', 'Token 1')
    await state.beginDiscovery('shared', true)
    await state.finishDiscovery('shared', [{ id: 'model-a', name: 'Model A' }])
    await state.beginDiscovery('shared', false)
    await state.failDiscovery('shared', 'failed', 'network failed')
    const account = (await state.snapshot()).accounts[0]
    expect(account?.discovery.phase).toBe('error')
    expect(account?.discovery.models).toEqual([{ id: 'model-a', name: 'Model A' }])
    expect(account?.discovery.errorMessage).toBe('network failed')
  })

  it('marks discovery stale and keeps selected models when token changes', async () => {
    const state = await store()
    await state.configureAccount('shared', 'account-1')
    await state.selectGroup('shared', 'group-1', 'Group 1')
    await state.selectToken('shared', 'token-1', 'Token 1')
    await state.beginDiscovery('shared', true)
    await state.finishDiscovery('shared', [{ id: 'model-a', name: 'Model A' }])
    await state.saveModels('shared', [{ id: 'model-a', name: 'Model A', protocol: 'openai-completions' }])
    await state.selectToken('shared', 'token-2', 'Token 2')
    const account = (await state.snapshot()).accounts[0]
    expect(account?.discovery.phase).toBe('stale')
    expect(account?.selectedModels).toEqual([{ id: 'model-a', name: 'Model A', protocol: 'openai-completions' }])
  })

  it('keeps model state when the same group and token are selected again', async () => {
    const state = await store()
    await state.configureAccount('shared', 'account-1')
    await state.selectGroup('shared', 'group-1', 'Group 1')
    await state.selectToken('shared', 'token-1', 'Token 1')
    await state.beginDiscovery('shared', true)
    await state.finishDiscovery('shared', [{ id: 'model-a', name: 'Model A' }])
    await state.saveModels('shared', [{ id: 'model-a', name: 'Model A', protocol: 'openai-completions' }])
    expect(await state.selectGroup('shared', 'group-1', 'Group 1')).toBe(false)
    expect(await state.selectToken('shared', 'token-1', 'Token 1')).toBe(false)
    expect((await state.snapshot()).accounts[0]?.selectedModels).toHaveLength(1)
  })
})
