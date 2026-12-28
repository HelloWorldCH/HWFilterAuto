// Tiering settings. Port of HWFilterAuto.Core/Tiering/TierSettings.cs.

import type { CurrencyUnit } from './units.ts'

/** Items worth at least `min` go to this tier. The last tier of a profile has no minimum. */
export interface TierRule {
  tier: string
  /** Text shown for this tier (S, A, T1...). */
  label: string
  min?: number
  unit: CurrencyUnit
}

/** An ordered list of tiers, most valuable first. */
export interface TierProfile {
  tiers: TierRule[]
}

/** Items: look up by name. UniqueBases: look up the base type, valued by its most expensive unique. */
export type PriceSource = 'Items' | 'UniqueBases'

/** How the blocks of one NeverSink $type are tiered. */
export interface TypeRule {
  profile: string
  source: PriceSource
  label: string
}

export interface TierSettings {
  profiles: Record<string, TierProfile>
  /** NeverSink $type tag to how it is tiered. Types not listed are left as the template has them. */
  types: Record<string, TypeRule>
  /** A unique (or precursor tablet) price counts only with at least this many listings. */
  minListings: number
  /** An exchange price counts only when about this many items were traded; fewer keeps the template tier. */
  minTraded: number
  /** A tiered item with no price goes to the lowest tier instead of keeping its template tier. */
  unpricedToLowest: boolean
  /** Item names never moved, whatever their price. */
  locked: string[]
  /** An item worth at least this much that the filter would hide is reported. */
  hiddenWarnMin: number
  hiddenWarnUnit: CurrencyUnit
  /** Add a Show block at the top of the filter for those items (the safety net). */
  rescueHidden: boolean
}

export const GENERAL_PROFILE = 'general'
export const UNIQUES_PROFILE = 'uniques'

export const DEFAULT_TYPES: Record<string, TypeRule> = {
  currency: { profile: GENERAL_PROFILE, source: 'Items', label: 'Currency' },
  'currency->emotions': { profile: GENERAL_PROFILE, source: 'Items', label: 'Liquid Emotions' },
  'currency->catalysts': { profile: GENERAL_PROFILE, source: 'Items', label: 'Catalysts' },
  'currency->essence': { profile: GENERAL_PROFILE, source: 'Items', label: 'Essences' },
  'currency->omen': { profile: GENERAL_PROFILE, source: 'Items', label: 'Omens' },
  'sockets->general': { profile: GENERAL_PROFILE, source: 'Items', label: 'Runes / Soul Cores / Idols' },
  'gems->lineage': { profile: GENERAL_PROFILE, source: 'Items', label: 'Lineage Gems' },
  'fragments->generic': { profile: GENERAL_PROFILE, source: 'Items', label: 'Fragments / Tablets' },
  xenotiering: { profile: GENERAL_PROFILE, source: 'Items', label: 'Forgemarks' },
  uniques: { profile: UNIQUES_PROFILE, source: 'UniqueBases', label: 'Uniques' },
}

export function createDefaultSettings(): TierSettings {
  return {
    profiles: {
      [GENERAL_PROFILE]: {
        tiers: [
          { tier: 's', label: 'S', min: 1, unit: 'Divine' },
          { tier: 'a', label: 'A', min: 5, unit: 'Chaos' },
          { tier: 'b', label: 'B', min: 1, unit: 'Chaos' },
          { tier: 'c', label: 'C', min: 5, unit: 'Exalted' },
          { tier: 'd', label: 'D', min: 2, unit: 'Exalted' },
          { tier: 'e', label: 'E', unit: 'Divine' },
        ],
      },
      [UNIQUES_PROFILE]: {
        tiers: [
          { tier: 't1', label: 'T1', min: 1, unit: 'Divine' },
          { tier: 't2', label: 'T2', min: 5, unit: 'Chaos' },
          { tier: 't3', label: 'T3', min: 1, unit: 'Chaos' },
          { tier: 'hideable', label: 'T4', unit: 'Divine' },
        ],
      },
    },
    types: structuredClone(DEFAULT_TYPES),
    minListings: 5,
    minTraded: 3,
    unpricedToLowest: false,
    locked: [],
    hiddenWarnMin: 5,
    hiddenWarnUnit: 'Chaos',
    rescueHidden: true,
  }
}

/** Fills in what saved settings from an older version lack. */
export function normalizeSettings(saved: Partial<TierSettings> | null | undefined): TierSettings {
  const defaults = createDefaultSettings()
  if (!saved || typeof saved !== 'object') return defaults
  const settings: TierSettings = {
    profiles: { ...defaults.profiles, ...(saved.profiles ?? {}) },
    types: { ...(saved.types ?? {}) },
    minListings: typeof saved.minListings === 'number' ? saved.minListings : defaults.minListings,
    minTraded: typeof saved.minTraded === 'number' && saved.minTraded >= 0 ? saved.minTraded : defaults.minTraded,
    unpricedToLowest: saved.unpricedToLowest === true,
    locked: Array.isArray(saved.locked) ? saved.locked.filter((l) => typeof l === 'string') : [],
    hiddenWarnMin: typeof saved.hiddenWarnMin === 'number' ? saved.hiddenWarnMin : defaults.hiddenWarnMin,
    hiddenWarnUnit:
      saved.hiddenWarnUnit === 'Divine' || saved.hiddenWarnUnit === 'Chaos' || saved.hiddenWarnUnit === 'Exalted'
        ? saved.hiddenWarnUnit
        : defaults.hiddenWarnUnit,
    rescueHidden: typeof saved.rescueHidden === 'boolean' ? saved.rescueHidden : defaults.rescueHidden,
  }
  for (const [name, profile] of Object.entries(defaults.profiles)) {
    if (!settings.profiles[name]?.tiers?.length) settings.profiles[name] = profile
  }
  for (const [type, rule] of Object.entries(DEFAULT_TYPES)) {
    if (!settings.types[type]) settings.types[type] = { ...rule }
  }
  return settings
}
