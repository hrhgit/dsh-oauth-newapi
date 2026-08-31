import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import {
  NewApiAccountEntry,
  NewApiManagementEntry,
  type NewApiEntryInjected,
} from './NewApiSettings.js'
import type {} from './model-entry-contract.js'
import {
  NEWAPI_ACCOUNT_RENDERER_KEY,
  NEWAPI_MANAGEMENT_RENDERER_KEY,
} from './model-entry-source.js'

/** Register both keyed presentation cells owned by the New API entry source. */
export function registerNewApiModelEntrySlots(
  scope: ClientContext,
  injected: NewApiEntryInjected,
): () => void {
  const disposeManagementEntry = scope.slots.inject(
    'settings.modelCenter.entry',
    () => scope.slots.register({
      name: 'settings.modelCenter.entry',
      key: NEWAPI_MANAGEMENT_RENDERER_KEY,
      inject: () => injected,
    }, NewApiManagementEntry),
  )
  let disposeAccountEntry: () => void
  try {
    disposeAccountEntry = scope.slots.inject(
      'settings.modelCenter.entry',
      () => scope.slots.register({
        name: 'settings.modelCenter.entry',
        key: NEWAPI_ACCOUNT_RENDERER_KEY,
        inject: () => injected,
      }, NewApiAccountEntry),
    )
  } catch (error) {
    try {
      disposeManagementEntry()
    } catch (disposeError) {
      throw new AggregateError([error, disposeError], 'Failed to register New API model-entry slots')
    }
    throw error
  }
  return () => {
    disposeAccountEntry()
    disposeManagementEntry()
  }
}
