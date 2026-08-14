import { useEffect, useState } from 'react'

export function usePersistedString(key: string, fallback = ''): [string, (value: string) => void] {
  const [value, setValue] = useState(() => {
    try { return window.localStorage.getItem(key) ?? fallback } catch { return fallback }
  })
  useEffect(() => {
    try { window.localStorage.setItem(key, value) } catch { /* Storage can be unavailable. */ }
  }, [key, value])
  return [value, setValue]
}
