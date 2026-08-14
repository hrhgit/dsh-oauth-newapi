/** Matches Host `validateInstanceId` in service.ts. */
export const INSTANCE_ID_PATTERN = /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/u

export function suggestInstanceId(displayName: string, issuer: string): string {
  const fromName = slugify(displayName)
  if (INSTANCE_ID_PATTERN.test(fromName)) return fromName
  const fromHost = slugify(hostnameOf(issuer))
  if (INSTANCE_ID_PATTERN.test(fromHost)) return fromHost
  return fromName || fromHost
}

function hostnameOf(issuer: string): string {
  const trimmed = issuer.trim()
  if (trimmed.length === 0) return ''
  try {
    return new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`).hostname
  } catch {
    return ''
  }
}

function slugify(value: string): string {
  const compact = value.trim().toLowerCase()
    .replace(/[^a-z0-9._-]+/gu, '-')
    .replace(/[-._]{2,}/gu, '-')
    .replace(/^[-._]+|[-._]+$/gu, '')
    .slice(0, 64)
    .replace(/[-._]+$/gu, '')
  if (compact.length === 0) return ''
  if (compact.length === 1) return /[a-z0-9]/u.test(compact) ? compact : ''
  return compact.replace(/^[^a-z0-9]+/u, '').replace(/[^a-z0-9]+$/u, '').slice(0, 64)
}
