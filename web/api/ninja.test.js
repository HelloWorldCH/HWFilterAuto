import { describe, expect, it } from 'vitest'
import { buildUpstream } from './ninja.js'

const call = (query) => buildUpstream(new URL(`https://site.example/api/ninja?${query}`))

describe('ninja proxy', () => {
  it('forwards the league list', () => {
    expect(call('path=data/index-state').upstream.href).toBe('https://poe.ninja/poe2/api/data/index-state')
  })

  it('forwards an overview with league and type', () => {
    const { upstream } = call('path=economy/exchange/current/overview&league=Conquerors+of+Wraeclast&type=Currency')
    expect(upstream.href).toBe(
      'https://poe.ninja/poe2/api/economy/exchange/current/overview?league=Conquerors+of+Wraeclast&type=Currency',
    )
  })

  it('also reads the path from the original address', () => {
    const { upstream } = buildUpstream(
      new URL('https://site.example/api/ninja/economy/stash/current/item/overview?league=Standard&type=UniqueWeapons'),
    )
    expect(upstream.href).toBe(
      'https://poe.ninja/poe2/api/economy/stash/current/item/overview?league=Standard&type=UniqueWeapons',
    )
  })

  it('refuses anything else', () => {
    expect(call('path=../../poe1/api/x')).toEqual({ error: 'unknown path' })
    expect(call('path=economy/stash/current/item/overview&league=x&type=a%26b')).toEqual({ error: 'bad type' })
    expect(call('path=economy/stash/current/item/overview&type=Currency')).toEqual({ error: 'bad league' })
  })
})
