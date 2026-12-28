// Finds valuable items the finished filter would hide, and builds the "safety" blocks that show
// them anyway. Port: HWFilterAuto.Core/Tiering/HiddenAudit.cs: keep the two in step.

import {
  type FilterBlock,
  type FilterDocument,
  formatBaseType,
  ordinalCompare,
  SAFETY_END,
  SAFETY_START,
  uncomment,
} from './filterDocument.ts'
import type { PricedItem, ResolvedPrices } from './prices.ts'
import { chooseTier, labelOf, TOLERANCE, tierTargets } from './retier.ts'
import { buildClassIndex, FilterSimulator, isActionLine, type Rarity } from './simulate.ts'
import type { TierSettings } from './tierSettings.ts'
import { formatNumber, type Rates, toDivine, unitShortName } from './units.ts'

export interface HiddenItem {
  name: string
  rarity: Rarity
  typeLabel: string
  price: PricedItem
  /** The block that hides it (indexes are those of the document before the safety blocks went in). */
  hiddenBy: FilterBlock
  hiddenByHeader: string
  reason: HiddenReason
  /** The block whose conditions and look the safety block copies. */
  rescueBlock: FilterBlock
  rescueTier: string
  /** The item classes it was judged with (guessed for an item the filter does not name). */
  classes: string[]
}

/**
 * OwnBlock: a block of its own section set to Hide. OtherBlock: a block from elsewhere that comes first.
 * NotInFilter: the template does not name it and a general block hides it. Only reported: a name the
 * game does not know would stop the whole filter loading.
 */
export type HiddenReason = 'OwnBlock' | 'OtherBlock' | 'NotInFilter'

/** What the program tells the player about a hidden valuable item, once the file is written. */
export interface HiddenReport {
  name: string
  rarity: Rarity
  typeLabel: string
  price: PricedItem
  /** 1-based line of the hiding block in the written file. */
  hiddenByLine: number
  hiddenByHeader: string
  reason: HiddenReason
  rescueTier: string
  /** The written file shows it (a safety block catches it first). */
  rescued: boolean
}

export function hiddenWarnLabel(settings: TierSettings): string {
  return `${formatNumber(settings.hiddenWarnMin, 2)} ${unitShortName(settings.hiddenWarnUnit)}`
}

/**
 * Every priced item worth at least the warning price that the filter would hide. Items the filter does
 * not name are judged as the items of the same poe.ninja category that it does name.
 */
export function findHiddenValuables(doc: FilterDocument, prices: ResolvedPrices, settings: TierSettings): HiddenItem[] {
  const sectionTypes = new Set(Object.keys(settings.types))
  const classes = buildClassIndex(doc, sectionTypes)
  const simulator = new FilterSimulator(doc)
  const known = doc.allBaseTypeNames()
  const minDivine = toDivine(prices.rates, settings.hiddenWarnMin, settings.hiddenWarnUnit) * (1 - TOLERANCE)
  const found: HiddenItem[] = []

  const sources: [Map<string, PricedItem>, Rarity][] = [
    [prices.items, 'Normal'],
    [prices.uniqueBases, 'Unique'],
  ]
  for (const [map, rarity] of sources) {
    const peers = categoryPeers(doc, settings, map, known, classes, rarity)
    for (const price of map.values()) {
      if (price.divine < minDivine) continue
      const inFilter = known.has(price.key)
      const itemClasses = inFilter ? classes(price.key) : peers.classesOf(price.category)
      const decision = simulator.decide({ name: price.key, classes: itemClasses, rarity })
      if (decision.shown || !decision.block) continue

      const hiddenBy = decision.block
      const home = inFilter ? homeType(doc, settings, price.key, rarity, hiddenBy) : peers.homeOf(price.category)
      const rescue = inFilter
        ? rescueFor(doc, settings, home, price.divine, prices.rates, hiddenBy)
        : { block: hiddenBy, label: '' }
      found.push({
        name: price.key,
        rarity,
        typeLabel: home ? settings.types[home].label : 'อื่นๆ',
        price,
        hiddenBy,
        hiddenByHeader: doc.lines[hiddenBy.start].trim(),
        reason: !inFilter
          ? 'NotInFilter'
          : home !== null && hiddenBy.type === home && hiddenBy.baseTypes.includes(price.key)
            ? 'OwnBlock'
            : 'OtherBlock',
        rescueBlock: rescue.block,
        rescueTier: rescue.label,
        classes: itemClasses,
      })
    }
  }
  // Most valuable first, then by name and rarity, so the file never depends on poe.ninja's answer order.
  return found.sort(
    (a, b) => b.price.divine - a.price.divine || ordinalCompare(a.name, b.name) || ordinalCompare(a.rarity, b.rarity),
  )
}

/** Whether a safety block can show the item: only names the template has (the game knows them). */
export function canRescue(item: { reason: HiddenReason }): boolean {
  return item.reason !== 'NotInFilter'
}

/**
 * What the filter does with the items of one poe.ninja category that it names: their item classes
 * (those at least half of them have) and the tiered section most of them sit in.
 */
function categoryPeers(
  doc: FilterDocument,
  settings: TierSettings,
  map: Map<string, PricedItem>,
  known: Set<string>,
  classes: (name: string) => string[],
  rarity: Rarity,
) {
  const names = new Map<string, string[]>()
  for (const p of map.values()) {
    if (!known.has(p.key)) continue
    const list = names.get(p.category)
    if (list) list.push(p.key)
    else names.set(p.category, [p.key])
  }
  for (const list of names.values()) list.sort(ordinalCompare)

  return {
    classesOf(category: string): string[] {
      const peers = names.get(category) ?? []
      const counts = new Map<string, number>()
      for (const name of peers) for (const c of new Set(classes(name))) counts.set(c, (counts.get(c) ?? 0) + 1)
      return [...counts]
        .filter(([, count]) => count * 2 >= peers.length)
        .map(([c]) => c)
        .sort(ordinalCompare)
    },
    homeOf(category: string): string | null {
      const wantedSource = rarity === 'Unique' ? 'UniqueBases' : 'Items'
      const peers = names.get(category) ?? []
      let best: string | null = null
      let bestCount = 0
      for (const [type, rule] of Object.entries(settings.types)) {
        if (rule.source !== wantedSource) continue
        const count = peers.filter((n) => doc.blocks.some((b) => b.type === type && b.baseTypes.includes(n))).length
        if (count > bestCount) [best, bestCount] = [type, count]
      }
      return best
    },
  }
}

/** The tiered section this item belongs to: the hiding block's own, else the first that names it. */
function homeType(doc: FilterDocument, settings: TierSettings, name: string, rarity: Rarity, hiddenBy: FilterBlock): string | null {
  const wantedSource = rarity === 'Unique' ? 'UniqueBases' : 'Items'
  const candidates = Object.entries(settings.types)
    .filter(([type, rule]) => rule.source === wantedSource && doc.blocks.some((b) => b.type === type && b.baseTypes.includes(name)))
    .map(([type]) => type)
  if (hiddenBy.type !== null && candidates.includes(hiddenBy.type)) return hiddenBy.type
  return candidates[0] ?? null
}

/**
 * The block a safety block copies: the tier the price deserves, or the nearest more valuable tier
 * that is shown when that one is set to Hide, or a less valuable shown one. An item outside the tiered
 * sections copies the block that hides it.
 */
function rescueFor(
  doc: FilterDocument,
  settings: TierSettings,
  home: string | null,
  divine: number,
  rates: Rates,
  hiddenBy: FilterBlock,
): { block: FilterBlock; label: string } {
  if (home !== null) {
    const profile = settings.profiles[settings.types[home].profile]
    if (profile && profile.tiers.length > 0) {
      const targets = tierTargets(doc.blocks.filter((b) => b.type === home), profile)
      const wanted = profile.tiers.findIndex((t) => t.tier === chooseTier(profile, divine, rates))
      const order = [
        ...Array.from({ length: wanted + 1 }, (_, i) => wanted - i),
        ...Array.from({ length: profile.tiers.length - wanted - 1 }, (_, i) => wanted + 1 + i),
      ]
      for (const pass of [true, false]) {
        for (const i of order) {
          const block = targets.get(profile.tiers[i].tier)
          if (block && (!pass || block.action !== 'Hide')) return { block, label: labelOf(profile, profile.tiers[i].tier) }
        }
      }
    }
  }
  return { block: hiddenBy, label: hiddenBy.tier ?? '' }
}

/**
 * Show blocks for the hidden items, one per copied block, to go at the very top of the file so they
 * win over every other block. Wrapped in markers: the next run removes them before it starts.
 */
export function buildSafetyLines(doc: FilterDocument, hidden: HiddenItem[], settings: TierSettings): string[] {
  const groups = new Map<FilterBlock, HiddenItem[]>()
  for (const item of hidden.filter(canRescue)) {
    const group = groups.get(item.rescueBlock)
    if (group) group.push(item)
    else groups.set(item.rescueBlock, [item])
  }

  const lines = [
    `${SAFETY_START} Items worth at least ${hiddenWarnLabel(settings)} that the rest of this filter would hide: they are shown here first.`,
  ]
  for (const [block, items] of groups) {
    const conditions: string[] = []
    const actions: string[] = []
    for (const raw of doc.lines.slice(block.start + 1, block.end)) {
      const line = (block.commented ? uncomment(raw) : raw).trim()
      if (line.length === 0 || line.startsWith('#') || /^BaseType\b/.test(line) || /^Continue\b/.test(line)) continue
      ;(isActionLine(line) ? actions : conditions).push('\t' + line)
    }
    lines.push(`Show # HWFilterAuto safety: ${items[0].typeLabel} ${items[0].rescueTier}`.trimEnd())
    lines.push(...conditions, '\t' + formatBaseType(items.map((i) => i.name)), ...actions, '')
  }
  lines.push(SAFETY_END, '')
  return lines
}
