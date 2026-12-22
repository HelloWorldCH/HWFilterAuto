// Currencies and exchange rates. Port of HWFilterAuto.Core/Pricing/CurrencyUnit.cs.

export type CurrencyUnit = 'Divine' | 'Chaos' | 'Exalted'

export const UNITS: CurrencyUnit[] = ['Divine', 'Chaos', 'Exalted']

/** Exchange rates of one league, as poe.ninja reports them. */
export interface Rates {
  chaosPerDivine: number
  exaltedPerDivine: number
}

export function toDivine(rates: Rates, value: number, unit: CurrencyUnit): number {
  switch (unit) {
    case 'Divine':
      return value
    case 'Chaos':
      return value / rates.chaosPerDivine
    case 'Exalted':
      return value / rates.exaltedPerDivine
  }
}

/** Like .NET's "0.##" format: at most `decimals` decimals, trailing zeros dropped. */
export function formatNumber(value: number, decimals: number): string {
  return String(Number(value.toFixed(decimals)))
}

/** A Divine value in the unit a player would say it in: div, then c, then ex. */
export function formatPrice(rates: Rates, divine: number): string {
  if (divine >= 1) return formatNumber(divine, divine >= 100 ? 0 : 2) + ' div'
  const chaos = divine * rates.chaosPerDivine
  if (chaos >= 1) return formatNumber(chaos, 1) + ' c'
  const ex = divine * rates.exaltedPerDivine
  return formatNumber(ex, ex >= 10 ? 0 : 1) + ' ex'
}

export function unitShortName(unit: CurrencyUnit): string {
  switch (unit) {
    case 'Divine':
      return 'div'
    case 'Chaos':
      return 'c'
    case 'Exalted':
      return 'ex'
  }
}
