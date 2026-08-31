import { useEffect, useState } from 'react'
import type { NewApiProtocol } from '../types.js'

export function usePersistedString(key: string, fallback = ''): [string, (value: string) => void] {
  const [value, setValue] = useState(() => {
    try { return window.localStorage.getItem(key) ?? fallback } catch { return fallback }
  })
  useEffect(() => {
    try { window.localStorage.setItem(key, value) } catch { /* Storage can be unavailable. */ }
  }, [key, value])
  return [value, setValue]
}

/** Persist only the non-secret wire-protocol draft, with validation on read. */
export function usePersistedProtocol(
  key: string,
  fallback: NewApiProtocol = 'openai-responses',
): [NewApiProtocol, (value: NewApiProtocol) => void] {
  const [stored, setStored] = usePersistedString(key, fallback)
  const value = stored === 'openai-completions' || stored === 'openai-responses' ? stored : fallback
  return [value, setStored]
}
