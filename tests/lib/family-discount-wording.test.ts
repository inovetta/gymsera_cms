import { describe, expect, it } from 'vitest'
import { METHOD_HELP } from '@/lib/family/view'

describe('family percent rule wording', () => {
  it('describes the value as a discount, not the share the family pays', () => {
    const help = METHOD_HELP.PERCENT_BY_SIZE
    expect(help).toContain('Discount percent off the regular price')
    expect(help).toContain('10 means the family pays 90%')
    expect(help).toContain('100 means free')
  })
})
