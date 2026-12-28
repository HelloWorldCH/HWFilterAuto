// poe.ninja prices. Port of HWFilterAuto.Core/Pricing/PoeNinjaClient.cs and PriceBook.cs.

import type { Rates } from './units.ts'

export const PRECURSOR_TABLETS = 'PrecursorTablets'

/** Stackable items, priced on poe.ninja's currency exchange. */
export const EXCHANGE_TYPES = [
  'Currency', 'Fragments', 'Abyss', 'LineageSupportGems', 'Essences', 'SoulCores', 'Idols', 'Runes',
  'Ritual', 'Expedition', 'Delirium', 'Breach', 'Verisium', 'Forgemarks',
]

/** Items priced from trade listings. */
export const LISTING_TYPES = [
  'UniqueWeapons', 'UniqueArmours', 'UniqueAccessories', 'UniqueFlasks', 'UniqueCharms', 'UniqueJewels',
  'UniqueRelics', 'UniqueTablets', PRECURSOR_TABLETS,
]

export interface LeagueInfo {
  name: string
  displayName: string
  hardcore: boolean
  indexed: boolean
  old: boolean
}

export interface ExchangePrice {
  name: string
  category: string
  divine: number
  volumeDivine: number
}

export interface ListingPrice {
  name: string
  baseType: string
  category: string
  divine: number
  listings: number
  corrupted: boolean
}

export interface PriceBook {
  league: string
  rates: Rates
  /** Epoch milliseconds. */
  fetchedAt: number
  exchange: ExchangePrice[]
  listings: ListingPrice[]
  warnings: string[]
}

/** One value used for tiering. `source` names the item it came from (for a unique base, the unique). */
export interface PricedItem {
  key: string
  divine: number
  category: string
  source: string
  /** Exchange items only: about how many were traded (poe.ninja volume / price). */
  traded?: number
}

export interface ResolvedPrices {
  rates: Rates
  items: Map<string, PricedItem>
  uniqueBases: Map<string, PricedItem>
  /** Exchange prices with too few trades to trust: the item keeps its template tier. */
  thin: Map<string, PricedItem>
}

/** Reads a poe.ninja API path (below /poe2/api/) and returns the parsed JSON, or null on 404. */
export type NinjaFetcher = (path: string) => Promise<unknown | null>

/** The fetcher the website uses: our own /api/ninja proxy (poe.ninja sends no CORS headers). */
export const proxyFetcher: NinjaFetcher = async (path) => {
  const response = await fetch(`/api/ninja/${path}`)
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

type Json = Record<string, unknown>

export async function getLeagues(fetcher: NinjaFetcher = proxyFetcher): Promise<LeagueInfo[]> {
  const root = (await fetcher('data/index-state')) as Json | null
  if (!root) throw new Error('poe.ninja ไม่มีรายชื่อลีค')
  const result: LeagueInfo[] = []
  readLeagues(root, 'economyLeagues', false, result)
  readLeagues(root, 'oldEconomyLeagues', true, result)
  return result
}

function readLeagues(root: Json, property: string, old: boolean, result: LeagueInfo[]): void {
  const leagues = root[property]
  if (!Array.isArray(leagues)) return
  for (const league of leagues as Json[]) {
    const name = typeof league.name === 'string' ? league.name : ''
    if (!name) continue
    result.push({
      name,
      displayName: typeof league.displayName === 'string' ? league.displayName : name,
      hardcore: league.hardcore === true,
      indexed: league.indexed === true,
      old,
    })
  }
}

export async function getPriceBook(
  league: string,
  fetcher: NinjaFetcher = proxyFetcher,
  onProgress?: (text: string) => void,
): Promise<PriceBook> {
  const exchange: ExchangePrice[] = []
  const listings: ListingPrice[] = []
  const warnings: string[] = []
  let rates: Rates | null = null
  let currencyRates: Rates | null = null

  const requests = [
    ...EXCHANGE_TYPES.map((type) => ({ type, exchange: true })),
    ...LISTING_TYPES.map((type) => ({ type, exchange: false })),
  ]
  let done = 0
  const query = `league=${encodeURIComponent(league)}`

  const run = async (request: { type: string; exchange: boolean }) => {
    const path = request.exchange
      ? `economy/exchange/current/overview?${query}&type=${request.type}`
      : `economy/stash/current/item/overview?${query}&type=${request.type}`
    try {
      const root = (await fetcher(path)) as Json | null
      // null: poe.ninja has no such category in this league (Unique Relics today). Nothing to price.
      if (root && request.exchange) {
        const parsed = readExchange(root, request.type)
        exchange.push(...parsed.prices)
        if (request.type === 'Currency') currencyRates = parsed.rates
        else rates ??= parsed.rates
      } else if (root) {
        listings.push(...readListings(root, request.type))
      }
      done++
      onProgress?.(`ดึงราคา ${done}/${requests.length}: ${request.type}`)
    } catch (error) {
      // One category failing (timeout, changed JSON) must not stop the others.
      warnings.push(`${request.type}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  // Four at a time, like the desktop version.
  const queue = [...requests]
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) await run(next)
    }),
  )

  const finalRates = currencyRates ?? rates
  if (!finalRates) throw new Error(`poe.ninja ไม่มีราคา Currency ของลีค "${league}" (${warnings.join('; ')})`)
  return { league, rates: finalRates, fetchedAt: Date.now(), exchange, listings, warnings }
}

/**
 * Values on poe.ninja are in the league's "primary" currency (Divine Orb in 1.0) and core.rates says
 * how much of each other currency one primary is worth.
 */
export function readCore(root: Json): { divinePerPrimary: number; rates: Rates } {
  const core = root.core as Json
  const primary = (typeof core.primary === 'string' ? core.primary : 'divine').toLowerCase()
  const perPrimary = new Map<string, number>([[primary, 1]])
  const rates = core.rates
  if (rates && typeof rates === 'object') {
    for (const [name, value] of Object.entries(rates as Json)) {
      if (typeof value === 'number') perPrimary.set(name.toLowerCase(), value)
    }
  }
  const divine = perPrimary.get('divine')
  if (!divine || divine <= 0) throw new Error('poe.ninja ไม่ได้บอกค่า Divine Orb')
  const chaos = perPrimary.get('chaos')
  const exalted = perPrimary.get('exalted')
  return {
    divinePerPrimary: divine,
    rates: {
      chaosPerDivine: chaos && chaos > 0 ? chaos / divine : NaN,
      exaltedPerDivine: exalted && exalted > 0 ? exalted / divine : NaN,
    },
  }
}

export function readExchange(root: Json, category: string): { rates: Rates; prices: ExchangePrice[] } {
  const { divinePerPrimary, rates } = readCore(root)
  const names = new Map<string, string>()
  if (Array.isArray(root.items)) {
    for (const item of root.items as Json[]) {
      if (typeof item.id === 'string' && typeof item.name === 'string') names.set(item.id, item.name)
    }
  }
  const prices: ExchangePrice[] = []
  for (const line of root.lines as Json[]) {
    const name = typeof line.id === 'string' ? names.get(line.id) : undefined
    if (name === undefined) continue
    const value = typeof line.primaryValue === 'number' ? line.primaryValue : 0
    const volume = typeof line.volumePrimaryValue === 'number' ? line.volumePrimaryValue : 0
    prices.push({ name, category, divine: value * divinePerPrimary, volumeDivine: volume * divinePerPrimary })
  }
  return { rates, prices }
}

export function readListings(root: Json, category: string): ListingPrice[] {
  const { divinePerPrimary } = readCore(root)
  const prices: ListingPrice[] = []
  for (const line of root.lines as Json[]) {
    const name = typeof line.name === 'string' ? line.name : ''
    const baseType = typeof line.baseType === 'string' ? line.baseType : ''
    if (!name || !baseType) continue
    const value = typeof line.primaryValue === 'number' ? line.primaryValue : 0
    const listingCount = typeof line.listingCount === 'number' ? line.listingCount : 0
    prices.push({
      name,
      baseType,
      category,
      divine: value * divinePerPrimary,
      listings: listingCount,
      corrupted: line.corrupted === true,
    })
  }
  return prices
}

/**
 * Turns the raw prices into the two lookups the tiering uses: item name to value, and unique base
 * type to the value of its most expensive unique. An exchange price backed by fewer than `minTraded`
 * items traded goes to `thin` instead: one or two trades at a silly price would otherwise give a cheap
 * item the Divine Orb look.
 */
export function resolvePrices(book: PriceBook, minListings: number, minTraded = 0): ResolvedPrices {
  const items = new Map<string, PricedItem>()
  const thin = new Map<string, PricedItem>()
  for (const price of book.exchange) {
    if (price.divine <= 0) continue
    const traded = price.volumeDivine / price.divine
    keep(traded < minTraded ? thin : items, {
      key: price.name,
      divine: price.divine,
      category: price.category,
      source: price.name,
      traded,
    })
  }

  const uniqueBases = new Map<string, PricedItem>()
  for (const price of book.listings) {
    if (price.divine <= 0 || price.corrupted || price.listings < minListings) continue
    if (price.category === PRECURSOR_TABLETS)
      keep(items, { key: price.baseType, divine: price.divine, category: price.category, source: price.baseType })
    else keep(uniqueBases, { key: price.baseType, divine: price.divine, category: price.category, source: price.name })
  }
  // A name with a trusted price in one category is not thin because of another.
  for (const key of items.keys()) thin.delete(key)
  return { rates: book.rates, items, uniqueBases, thin }
}

function keep(map: Map<string, PricedItem>, item: PricedItem): void {
  const existing = map.get(item.key)
  if (!existing || existing.divine < item.divine) map.set(item.key, item)
}
