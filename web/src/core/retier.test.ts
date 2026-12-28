// Same cases as tests/HWFilterAuto.Tests/RetierTests.cs, so the web and desktop versions agree.
import { describe, expect, it } from 'vitest'
import { FilterDocument } from './filterDocument.ts'
import { defaultOutputName } from './generate.ts'
import type { PricedItem, ResolvedPrices } from './prices.ts'
import { retier } from './retier.ts'
import type { TierSettings } from './tierSettings.ts'
import type { Rates } from './units.ts'
import { formatPrice } from './units.ts'

// A cut-down NeverSink layout: a hand-styled tier (ss), a main tier list with a second hand-styled
// block in the same tier (Divine), an empty tier left commented out, and a section nobody tiers.
const TEMPLATE = [
  '# header',
  '',
  'Show # $type->currency $tier->ss !apex_stier',
  '\tClass == "Stackable Currency"',
  '\tBaseType == "Mirror of Kalandra"',
  '\tCustomAlertSound "sounds/mirror.mp3" 100',
  '',
  'Show # $type->currency $tier->s !apex_stier',
  '\tClass == "Stackable Currency"',
  '\tBaseType == "Fracturing Orb" "Thaumaturgic Flux (Level 20)"',
  '\tSetBackgroundColor 255 255 255 255',
  '\tCustomAlertSound "sounds/ou.mp3" 100',
  '',
  'Show # $type->currency $tier->s !apex_stier',
  '\tClass == "Stackable Currency"',
  '\tBaseType == "Divine Orb"',
  '\tCustomAlertSound "sounds/dv.mp3" 100',
  '',
  'Show # %H8 $type->currency $tier->a !currency_a',
  '\tClass == "Stackable Currency"',
  '\tBaseType == "Orb of Annulment"',
  '\tSetBackgroundColor 245 105 90 255',
  '',
  '#Show  # %H7 $type->currency $tier->b !currency_b',
  '#\tClass == "Stackable Currency"',
  '#\tSetBackgroundColor 245 105 90 255',
  '',
  'Hide # %H6 $type->currency $tier->c !currency_c',
  '\tClass == "Stackable Currency"',
  '\tBaseType == "Chaos Orb" "Mystery Orb"',
  '\tSetFontSize 40',
  '',
  'Show # $type->gems->special $tier->c',
  '\tBaseType == "Fracturing Orb"',
  '',
].join('\r\n')

const RATES: Rates = { chaosPerDivine: 25, exaltedPerDivine: 300 }

function settings(): TierSettings {
  return {
    profiles: {
      general: {
        tiers: [
          { tier: 's', label: 'S', min: 1, unit: 'Divine' },
          { tier: 'a', label: 'A', min: 5, unit: 'Chaos' },
          { tier: 'b', label: 'B', min: 1, unit: 'Chaos' },
          { tier: 'c', label: 'C', unit: 'Divine' },
        ],
      },
    },
    types: { currency: { profile: 'general', source: 'Items', label: 'Currency' } },
    minListings: 5,
    minTraded: 3,
    unpricedToLowest: false,
    locked: [],
    hiddenWarnMin: 5,
    hiddenWarnUnit: 'Chaos',
    rescueHidden: true,
  }
}

function prices(...items: [string, number][]): ResolvedPrices {
  const map = new Map<string, PricedItem>(
    items.map(([name, divine]) => [name, { key: name, divine, category: 'Currency', source: name }]),
  )
  return { rates: RATES, items: map, uniqueBases: new Map(), thin: new Map() }
}

function block(doc: FilterDocument, type: string, tier: string, index = 0) {
  return doc.blocks.filter((b) => b.type === type && b.tier === tier)[index]
}

describe('retier', () => {
  it('moves a cheap item out of the divine tier and brings an empty tier alive', () => {
    const doc = FilterDocument.fromText(TEMPLATE)
    // Thaumaturgic Flux (Level 20) is worth about 1 chaos: it must leave tier S for tier B, which the
    // template left commented out because it was empty.
    const result = retier(doc, prices(['Thaumaturgic Flux (Level 20)', 0.044], ['Fracturing Orb', 1.5]), settings())

    expect(block(doc, 'currency', 's').baseTypes).toEqual(['Fracturing Orb'])
    const b = block(doc, 'currency', 'b')
    expect(b.commented).toBe(false)
    expect(b.baseTypes).toEqual(['Thaumaturgic Flux (Level 20)'])
    expect(doc.toText()).toContain(
      'Show # %H7 $type->currency $tier->b !currency_b\r\n\tClass == "Stackable Currency"\r\n\tBaseType == "Thaumaturgic Flux (Level 20)"\r\n\tSetBackgroundColor 245 105 90 255\r\n',
    )
    const change = result.changes.find((c) => c.name === 'Thaumaturgic Flux (Level 20)')!
    expect([change.oldTier, change.newTier, change.kind]).toEqual(['S', 'B', 'Moved'])
    expect(change.newStyle.background).toEqual([245, 105, 90, 255])
  })

  it('comments out an emptied tier without its BaseType line', () => {
    const doc = FilterDocument.fromText(TEMPLATE)
    retier(doc, prices(['Orb of Annulment', 2]), settings())

    expect(block(doc, 'currency', 'a').commented).toBe(true)
    expect(doc.toText()).toContain(
      '#Show # %H8 $type->currency $tier->a !currency_a\r\n#\tClass == "Stackable Currency"\r\n#\tSetBackgroundColor 245 105 90 255\r\n',
    )
    expect(block(doc, 'currency', 's').baseTypes).toContain('Orb of Annulment')
  })

  it('leaves hand-styled blocks and unpriced items alone', () => {
    const doc = FilterDocument.fromText(TEMPLATE)
    const result = retier(doc, prices(['Divine Orb', 1], ['Mirror of Kalandra', 0.01]), settings())

    expect(block(doc, 'currency', 'ss').baseTypes).toEqual(['Mirror of Kalandra'])
    expect(block(doc, 'currency', 's', 1).baseTypes).toEqual(['Divine Orb'])
    expect(block(doc, 'currency', 'c').baseTypes).toContain('Mystery Orb')
    expect(result.changes.find((c) => c.name === 'Mystery Orb')!.kind).toBe('NoPrice')
  })

  it('keeps untiered sections and Hide actions', () => {
    const doc = FilterDocument.fromText(TEMPLATE)
    retier(doc, prices(['Fracturing Orb', 0.001]), settings())

    expect(block(doc, 'gems->special', 'c').baseTypes).toEqual(['Fracturing Orb'])
    const c = block(doc, 'currency', 'c')
    expect(c.action).toBe('Hide')
    expect(c.baseTypes).toEqual(['Chaos Orb', 'Fracturing Orb', 'Mystery Orb'])
  })

  it('counts the Chaos Orb as one chaos despite rounding', () => {
    const doc = FilterDocument.fromText(TEMPLATE)
    retier(doc, prices(['Chaos Orb', 0.9998 / 25]), settings())
    expect(block(doc, 'currency', 'b').baseTypes).toContain('Chaos Orb')
  })

  it('does not move locked items', () => {
    const doc = FilterDocument.fromText(TEMPLATE)
    const s = settings()
    s.locked.push('thaumaturgic flux (level 20)')
    retier(doc, prices(['Thaumaturgic Flux (Level 20)', 0.001]), s)
    expect(block(doc, 'currency', 's').baseTypes).toContain('Thaumaturgic Flux (Level 20)')
  })

  it('can send unpriced items to the lowest tier', () => {
    const doc = FilterDocument.fromText(TEMPLATE)
    const s = settings()
    s.unpricedToLowest = true
    retier(doc, prices(), s)
    expect(block(doc, 'currency', 'c').baseTypes).toEqual([
      'Chaos Orb',
      'Fracturing Orb',
      'Mystery Orb',
      'Orb of Annulment',
      'Thaumaturgic Flux (Level 20)',
    ])
    expect(block(doc, 'currency', 's').commented).toBe(true)
  })

  it('round-trips an untouched file byte for byte', () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(TEMPLATE + 'ข้อความไทย')])
    expect(FilterDocument.fromBytes(bytes).toBytes()).toEqual(bytes)
  })

  it('replaces the generated header on the next run', () => {
    const doc = FilterDocument.fromText(TEMPLATE)
    doc.setGeneratedHeader(['first run'])
    doc.setGeneratedHeader(['second run'])
    const text = doc.toText()
    expect(text.startsWith('# [HWFilterAuto]\r\n# second run\r\n# [/HWFilterAuto]\r\n\r\n# header')).toBe(true)
    expect(text).not.toContain('first run')
  })
})

describe('helpers', () => {
  it('formats prices like the desktop version', () => {
    expect(formatPrice(RATES, 15.244)).toBe('15.24 div')
    expect(formatPrice(RATES, 1502)).toBe('1502 div')
    expect(formatPrice(RATES, 0.044)).toBe('1.1 c')
    expect(formatPrice(RATES, 0.01)).toBe('3 ex')
    expect(formatPrice(RATES, 0.05)).toBe('1.3 c')
  })

  it('names the output after the template', () => {
    expect(defaultOutputName('playkite1.0.filter')).toBe('playkite1.0_auto.filter')
    expect(defaultOutputName('playkite1.0_auto.filter')).toBe('playkite1.0_auto.filter')
  })
})
