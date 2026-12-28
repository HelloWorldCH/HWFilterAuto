// Moves items between the tier blocks of a NeverSink-style filter according to their price.
// Only the BaseType lists change: every block keeps the colours, sounds and Show/Hide the template
// gave it. Port of HWFilterAuto.Core/Tiering/Retierer.cs: keep the two in step.

import { type BlockStyle, type FilterBlock, FilterDocument } from './filterDocument.ts'
import type { PricedItem, ResolvedPrices } from './prices.ts'
import type { TierProfile, TierSettings, TypeRule } from './tierSettings.ts'
import { type Rates, toDivine } from './units.ts'

/**
 * Moved: priced, other tier. Same: priced, right tier. NoPrice: kept. Locked: left alone on purpose.
 * ThinVolume: a price with too few trades behind it, kept.
 */
export type TierChangeKind = 'Moved' | 'Same' | 'NoPrice' | 'Locked' | 'ThinVolume'

export interface TierChange {
  type: string
  typeLabel: string
  name: string
  price: PricedItem | null
  oldTier: string
  newTier: string
  newShown: boolean
  kind: TierChangeKind
  /** How the item looks in game after the change (the target block's colours). */
  newStyle: BlockStyle
  oldStyle: BlockStyle
}

export interface RetierResult {
  changes: TierChange[]
  /** Priced items the template does not name at all: the filter's "unknown item" rule shows them. */
  notInTemplate: PricedItem[]
  moved: number
}

/**
 * How far under a threshold a price may be and still count: poe.ninja's Chaos Orb price and its
 * Chaos rate differ a little (0.9998 c for one Chaos Orb), and "1 c" should include the Chaos Orb.
 */
export const TOLERANCE = 0.02

export function retier(doc: FilterDocument, prices: ResolvedPrices, settings: TierSettings): RetierResult {
  const changes: TierChange[] = []
  const updates = new Map<FilterBlock, string[]>()
  const locked = new Set(settings.locked.map((l) => l.toLowerCase()))

  for (const [type, rule] of Object.entries(settings.types)) {
    const profile = settings.profiles[rule.profile]
    if (!profile || profile.tiers.length === 0) continue
    const blocks = doc.blocks.filter((b) => b.type === type)
    if (blocks.length === 0) continue
    retierType(type, rule, profile, blocks, prices, settings, locked, updates, changes)
  }

  doc.applyBaseTypes(updates)

  const known = doc.allBaseTypeNames()
  const notInTemplate = [...prices.items.values(), ...prices.uniqueBases.values()]
    .filter((item) => !known.has(item.key))
    .sort((a, b) => b.divine - a.divine)
  return { changes, notInTemplate, moved: changes.filter((c) => c.kind === 'Moved').length }
}

function retierType(
  type: string,
  rule: TypeRule,
  profile: TierProfile,
  blocks: FilterBlock[],
  prices: ResolvedPrices,
  settings: TierSettings,
  locked: Set<string>,
  updates: Map<FilterBlock, string[]>,
  changes: TierChange[],
): void {
  // The block each tier's items go to. A tier can have extra blocks with the same tag (the Divine Orb
  // has its own block with its own sound inside tier S): the one with the most names is the tier's
  // list, the others are styled by hand and left alone.
  const targets = tierTargets(blocks, profile)
  if (targets.size === 0) return

  const targetSet = new Set(targets.values())
  const tierOf = new Map<FilterBlock, string>([...targets].map(([tier, block]) => [block, tier]))

  // Names given their own sound in a block outside the tier lists (Mirror, Divine, a belt with a
  // custom sound...) stay exactly where the template put them.
  const handStyled = new Set(
    blocks.filter((b) => !targetSet.has(b) && b.hasCustomSound).flatMap((b) => b.baseTypes),
  )

  const newLists = new Map<FilterBlock, string[]>([...targetSet].map((b) => [b, [...b.baseTypes]]))
  const map = rule.source === 'UniqueBases' ? prices.uniqueBases : prices.items
  const names = [...new Set([...targetSet].flatMap((b) => b.baseTypes))]

  for (const name of names) {
    const current = [...targetSet].filter((b) => b.baseTypes.includes(name))
    const oldTier = current.map((b) => labelOf(profile, tierOf.get(b)!)).join('+')
    const oldShown = current.length > 0 && !current[0].commented && current[0].action !== 'Hide'
    const oldStyle = current[0]?.style ?? {}
    const base = { type, typeLabel: rule.label, name, oldTier, oldStyle }

    if (locked.has(name.toLowerCase()) || handStyled.has(name)) {
      changes.push({ ...base, price: map.get(name) ?? null, newTier: oldTier, newShown: oldShown, kind: 'Locked', newStyle: oldStyle })
      continue
    }

    const price = map.get(name) ?? null
    const thin = !price && rule.source === 'Items' ? prices.thin.get(name) : undefined
    if (thin) {
      changes.push({ ...base, price: thin, newTier: oldTier, newShown: oldShown, kind: 'ThinVolume', newStyle: oldStyle })
      continue
    }
    let wanted: string
    if (price) wanted = chooseTier(profile, price.divine, prices.rates)
    else if (settings.unpricedToLowest) wanted = profile.tiers[profile.tiers.length - 1].tier
    else {
      changes.push({ ...base, price: null, newTier: oldTier, newShown: oldShown, kind: 'NoPrice', newStyle: oldStyle })
      continue
    }

    const target = resolveBlock(profile, targets, wanted)
    const alreadyThere = current.length === 1 && current[0] === target
    if (!alreadyThere) {
      for (const block of current) {
        const list = newLists.get(block)!
        const index = list.indexOf(name)
        if (index >= 0) list.splice(index, 1)
      }
      newLists.get(target)!.push(name)
    }

    changes.push({
      ...base,
      price,
      newTier: labelOf(profile, tierOf.get(target)!),
      newShown: target.action !== 'Hide',
      kind: alreadyThere ? 'Same' : 'Moved',
      newStyle: target.style,
    })
  }

  for (const [block, list] of newLists) {
    const same = list.length === block.baseTypes.length && list.every((n, i) => n === block.baseTypes[i])
    if (!same) updates.set(block, list)
  }
}

/** For each tier of the profile, the block that holds its list: the one with the most names. */
export function tierTargets(blocks: FilterBlock[], profile: TierProfile): Map<string, FilterBlock> {
  const targets = new Map<string, FilterBlock>()
  for (const tier of profile.tiers) {
    let main: FilterBlock | undefined
    for (const b of blocks) {
      if (b.tier !== tier.tier) continue
      if (!main || b.baseTypes.length > main.baseTypes.length) main = b
    }
    if (main) targets.set(tier.tier, main)
  }
  return targets
}

/** The highest tier whose minimum the price reaches; the last tier otherwise. */
export function chooseTier(profile: TierProfile, divine: number, rates: Rates): string {
  for (const tier of profile.tiers) {
    if (tier.min !== undefined && tier.min !== null && divine >= toDivine(rates, tier.min, tier.unit) * (1 - TOLERANCE))
      return tier.tier
  }
  return profile.tiers[profile.tiers.length - 1].tier
}

/**
 * The block for a tier. When the template has no block for it, the next lower tier that has one is
 * used, and failing that the lowest tier the template has.
 */
function resolveBlock(profile: TierProfile, targets: Map<string, FilterBlock>, tier: string): FilterBlock {
  const index = profile.tiers.findIndex((t) => t.tier === tier)
  for (let i = index; i < profile.tiers.length; i++) {
    const block = targets.get(profile.tiers[i].tier)
    if (block) return block
  }
  for (let i = index - 1; i >= 0; i--) {
    const block = targets.get(profile.tiers[i].tier)
    if (block) return block
  }
  throw new Error('No tier block found.')
}

export function labelOf(profile: TierProfile, tier: string): string {
  const label = profile.tiers.find((t) => t.tier === tier)?.label
  return label ? label : tier
}
