import { describe, expect, it } from 'vitest'
import { INSTANCE_ID_PATTERN, suggestInstanceId } from '../src/client/instance-id.js'

describe('suggestInstanceId', () => {
  it('slugs a display name into a valid instance id', () => {
    expect(suggestInstanceId('Test Lab', '')).toBe('test-lab')
    expect(INSTANCE_ID_PATTERN.test(suggestInstanceId('Test Lab', ''))).toBe(true)
  })

  it('falls back to the site hostname when the display name has no latin characters', () => {
    expect(suggestInstanceId('测试站点', 'https://ai-hub.space')).toBe('ai-hub.space')
  })

  it('returns an empty string when nothing can be slugged', () => {
    expect(suggestInstanceId('测试', '')).toBe('')
  })
})
