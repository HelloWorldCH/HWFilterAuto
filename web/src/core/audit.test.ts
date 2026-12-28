// Same cases as tests/HWFilterAuto.Tests/HiddenAuditTests.cs.
import { describe, expect, it } from 'vitest'
import { FilterDocument, SAFETY_START } from './filterDocument.ts'
import { generateFilter } from './generate.ts'
import type { PriceBook } from './prices.ts'
import { buildClassIndex, FilterSimulator } from './simulate.ts'
import type { TierSettings } from './tierSettings.ts'

// Uniques with a boss-drop tier set to Hide outside the tier list, and a hide layer that catches the
// Chaos Orb before its own currency tier does.
const TEMPLATE = [
  'Hide # $type->hidelayer $tier->currency',
  '\tClass == "Stackable Currency"',
  '\tBaseType == "Chaos Orb"',
  '\tSetFontSize 18',
  '',
  'Show # $type->uniques $tier->t1 !apex_stier',
  '\tRarity Unique',
  '\tBaseType == "Gold Ring"',
  '\tSetBackgroundColor 255 255 255 255',
  '\tPlayAlertSound 6 300',
  '',
  'Show # $type->uniques $tier->t2',
  '\tRarity Unique',
  '\tBaseType == "Iron Ring"',
  '\tSetBackgroundColor 188 96 37 255',
  '',
  'Hide # $type->uniques $tier->t3boss',
  '\tRarity Unique',
  '\tBaseType == "Silk Robe"',
  '\tSetFontSize 42',
  '',
  'Hide # $type->uniques $tier->hideable',
  '\tRarity Unique',
  '\tBaseType == "Plate Belt"',
  '\tSetFontSize 40',
  '',
  'Show # $type->currency $tier->b',
  '\tClass == "Stackable Currency"',
  '\tBaseType == "Chaos Orb"',
  '\tSetBackgroundColor 245 105 90 255',
  '',
  'Hide # $type->currency $tier->c',
  '\tClass == "Stackable Currency"',
  '\tBaseType == "Exalted Orb"',
  '',
].join('\n')

function settings(patch: Partial<TierSettings> = {}): TierSettings {
  return {
    profiles: {
      general: {
        tiers: [
          { tier: 'b', label: 'B', min: 1, unit: 'Chaos' },
          { tier: 'c', label: 'C', unit: 'Divine' },
        ],
      },
      uniques: {
        tiers: [
          { tier: 't1', label: 'T1', min: 1, unit: 'Divine' },
          { tier: 't2', label: 'T2', min: 5, unit: 'Chaos' },
          { tier: 'hideable', label: 'T4', unit: 'Divine' },
        ],
      },
    },
    types: {
      currency: { profile: 'general', source: 'Items', label: 'Currency' },
      uniques: { profile: 'uniques', source: 'UniqueBases', label: 'Uniques' },
    },
    minListings: 5,
    minTraded: 3,
    unpricedToLowest: false,
    locked: [],
    hiddenWarnMin: 5,
    hiddenWarnUnit: 'Chaos',
    rescueHidden: true,
    ...patch,
  }
}

const BOOK: PriceBook = {
  league: 'Test',
  rates: { chaosPerDivine: 25, exaltedPerDivine: 300 },
  fetchedAt: Date.UTC(2026, 11, 22),
  exchange: [{ name: 'Chaos Orb', category: 'Currency', divine: 0.04, volumeDivine: 100 }],
  listings: [
    { name: 'Temporalis', baseType: 'Silk Robe', category: 'UniqueArmours', divine: 2000, listings: 28, corrupted: false },
    { name: 'Andvarius', baseType: 'Gold Ring', category: 'UniqueAccessories', divine: 3, listings: 50, corrupted: false },
  ],
  warnings: [],
}

const run = (s: TierSettings, template = TEMPLATE) =>
  generateFilter(new TextEncoder().encode(template), 'test.filter', BOOK, s, new Date(2026, 11, 22, 12, 0))
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

describe('hidden valuables', () => {
  it('reports a valuable unique hidden by a tier outside the tier list and shows it with the T1 look', () => {
    const result = run(settings())
    expect(result.hidden).toHaveLength(1)
    const silk = result.hidden[0]
    expect([silk.name, silk.reason, silk.rescueTier, silk.rescued]).toEqual(['Silk Robe', 'OwnBlock', 'T1', true])
    expect(silk.hiddenByHeader).toBe('Hide # $type->uniques $tier->t3boss')

    const out = text(result.bytes)
    expect(out).toContain(
      'Show # HWFilterAuto safety: Uniques T1\n\tRarity Unique\n\tBaseType == "Silk Robe"\n\tSetBackgroundColor 255 255 255 255\n\tPlayAlertSound 6 300\n',
    )
    expect(out).toContain('# Safety   : 1 items worth >= 5 c that this filter hid are shown by the safety blocks below')
    // The reported line points at the hiding block in the written file.
    expect(out.split('\n')[silk.hiddenByLine - 1]).toBe('Hide # $type->uniques $tier->t3boss')
  })

  it('names a block from elsewhere that hides an item first', () => {
    const result = run(settings({ hiddenWarnMin: 1 }))
    const chaos = result.hidden.find((h) => h.name === 'Chaos Orb')!
    expect([chaos.reason, chaos.rescueTier, chaos.rescued]).toEqual(['OtherBlock', 'B', true])
    expect(text(result.bytes)).toContain(
      'Show # HWFilterAuto safety: Currency B\n\tClass == "Stackable Currency"\n\tBaseType == "Chaos Orb"\n\tSetBackgroundColor 245 105 90 255\n',
    )
    expect(result.retier.changes.find((c) => c.name === 'Chaos Orb')!.newShown).toBe(true)
  })

  it('only warns when the safety net is off', () => {
    const result = run(settings({ rescueHidden: false }))
    expect(result.hidden.map((h) => [h.name, h.rescued])).toEqual([['Silk Robe', false]])
    const out = text(result.bytes)
    expect(out).not.toContain(SAFETY_START)
    expect(out).toContain('# Warning  : 1 items worth >= 5 c are hidden by this filter (safety net off)')
  })

  it('warns about a valuable item the template does not name, without adding it', () => {
    // A catch-all at the end hides every other currency; the template has no Orb of Annulment.
    const template = TEMPLATE + ['Hide # $type->hideall', '\tClass == "Stackable Currency"', '\tSetFontSize 18', ''].join('\n')
    const book: PriceBook = {
      ...BOOK,
      exchange: [...BOOK.exchange, { name: 'Orb of Annulment', category: 'Currency', divine: 0.5, volumeDivine: 50 }],
    }
    const result = generateFilter(new TextEncoder().encode(template), 'test.filter', book, settings(), new Date(2026, 11, 22, 12, 0))
    const annul = result.hidden.find((h) => h.name === 'Orb of Annulment')!
    expect([annul.reason, annul.rescued, annul.typeLabel, annul.hiddenByHeader]).toEqual([
      'NotInFilter',
      false,
      'Currency',
      'Hide # $type->hideall',
    ])
    const out = text(result.bytes)
    expect(out).not.toContain('Orb of Annulment')
    expect(out).toContain('# Warning  : 1 items worth >= 5 c are not in the template and are hidden (update the template)')
    expect(out).toContain('# Safety   : 1 items worth >= 5 c')
  })

  it('keeps the template tier for a price with too few trades', () => {
    // Exalted Orb at 2.5 c would go from C to B, but only one was traded.
    const book: PriceBook = {
      ...BOOK,
      exchange: [...BOOK.exchange, { name: 'Exalted Orb', category: 'Currency', divine: 0.1, volumeDivine: 0.1 }],
    }
    const build = (minTraded: number) =>
      generateFilter(new TextEncoder().encode(TEMPLATE), 'test.filter', book, settings({ minTraded }), new Date(2026, 11, 22, 12, 0))
    const thin = build(3).retier.changes.find((c) => c.name === 'Exalted Orb')!
    expect([thin.kind, thin.oldTier, thin.newTier, thin.price?.traded]).toEqual(['ThinVolume', 'C', 'C', 1])
    const moved = build(0).retier.changes.find((c) => c.name === 'Exalted Orb')!
    expect([moved.kind, moved.newTier]).toEqual(['Moved', 'B'])
  })

  it('replaces the safety blocks when a generated file is used as the template', () => {
    const first = text(run(settings()).bytes)
    const second = text(run(settings(), first).bytes)
    expect(second.split(SAFETY_START).length - 1).toBe(1)
    expect(second).toBe(first)
  })
})

describe('simulator', () => {
  it('lets a later block override a Continue block', () => {
    const doc = FilterDocument.fromText(
      ['Hide', '\tBaseType == "Divine Orb"', '\tContinue', '', 'Show', '\tBaseType == "Divine Orb"', ''].join('\n'),
    )
    const decision = new FilterSimulator(doc).decide({ name: 'Divine Orb', classes: [], rarity: 'Normal' })
    expect(decision.shown).toBe(true)
  })

  it('reads classes from the item section, not from mixed blocks', () => {
    const doc = FilterDocument.fromText(
      [
        'Show # $type->exotic $tier->x',
        '\tClass == "Body Armours" "Boots"',
        '\tBaseType == "Ritual Tablet" "Silk Robe"',
        '',
        'Show # $type->fragments->generic $tier->a',
        '\tBaseType == "Ritual Tablet"',
        '',
      ].join('\n'),
    )
    const classes = buildClassIndex(doc, new Set(['fragments->generic']))
    expect(classes('Ritual Tablet')).toEqual([])
    expect(classes('Silk Robe')).toEqual(['Body Armours', 'Boots'])
  })

  it('treats conditions it cannot judge as not met', () => {
    const doc = FilterDocument.fromText(['Hide', '\tWidth >= 2', '\tBaseType == "Silk Robe"', ''].join('\n'))
    expect(new FilterSimulator(doc).decide({ name: 'Silk Robe', classes: [], rarity: 'Unique' }).shown).toBe(true)
  })
})
