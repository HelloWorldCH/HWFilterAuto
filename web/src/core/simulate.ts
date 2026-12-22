// Decides, like the game does, which block of a filter shows or hides an item: blocks are read top
// to bottom, the first matching block wins, and a block with Continue lets later blocks override it.
// The item is a plain endgame drop (area level 80, stack of 1, not corrupted, no quality or
// sockets). A condition this cannot judge (Width, DropLevel, HasExplicitMod...) counts as not met,
// so blocks that need it are skipped. Port: HWFilterAuto.Core/Filter/FilterSimulator.cs.

import type { FilterBlock, FilterDocument } from './filterDocument.ts'

export type Rarity = 'Normal' | 'Magic' | 'Rare' | 'Unique'

export interface SimItem {
  /** Base type (the item name for currency, the base for a unique). */
  name: string
  /** Item classes this item may have, read from the filter's own blocks; empty if unknown. */
  classes: string[]
  rarity: Rarity
}

export const SIM_AREA_LEVEL = 80

export interface Decision {
  /** The block that decides visibility, or null when no block matches (the game then shows it). */
  block: FilterBlock | null
  shown: boolean
}

type Test = (item: SimItem) => boolean

interface CompiledBlock {
  block: FilterBlock
  hide: boolean
  continues: boolean
  tests: Test[]
}

const RARITIES: Rarity[] = ['Normal', 'Magic', 'Rare', 'Unique']
const CONDITION = /^\s*([A-Za-z]+)\s*(==|!=|<=|>=|=|<|>|!)?\s*(.*)$/
const VALUE = /"([^"]*)"|(\S+)/g
const ACTIONS = new Set([
  'SetFontSize', 'SetTextColor', 'SetBorderColor', 'SetBackgroundColor', 'PlayAlertSound',
  'PlayAlertSoundPositional', 'CustomAlertSound', 'CustomAlertSoundOptional', 'DisableDropSound',
  'EnableDropSound', 'DisableDropSoundIfAlertSound', 'EnableDropSoundIfAlertSound', 'MinimapIcon',
  'PlayEffect', 'Continue',
])

/** Number properties of a plain endgame drop. Others (Width, DropLevel, BaseArmour...) are unknown. */
const NUMBERS: Record<string, number> = {
  AreaLevel: SIM_AREA_LEVEL,
  ItemLevel: SIM_AREA_LEVEL,
  StackSize: 1,
  Quality: 0,
  Sockets: 0,
  GemLevel: 0,
  WaystoneTier: 0,
}

export function isActionLine(line: string): boolean {
  const keyword = /^\s*([A-Za-z]+)/.exec(line)?.[1]
  return keyword !== undefined && ACTIONS.has(keyword)
}

export class FilterSimulator {
  private readonly compiled: CompiledBlock[]

  constructor(doc: FilterDocument) {
    this.compiled = doc.blocks
      .filter((b) => !b.commented)
      .map((block) => compileBlock(block, doc.lines.slice(block.start + 1, block.end)))
  }

  decide(item: SimItem): Decision {
    let last: CompiledBlock | null = null
    for (const cb of this.compiled) {
      if (!cb.tests.every((test) => test(item))) continue
      last = cb
      if (!cb.continues) break
    }
    return { block: last?.block ?? null, shown: last ? !last.hide : true }
  }
}

function compileBlock(block: FilterBlock, body: string[]): CompiledBlock {
  const tests: Test[] = []
  let continues = false
  for (const raw of body) {
    const line = stripComment(raw)
    if (line.trim().length === 0) continue
    const match = CONDITION.exec(line)
    if (!match) {
      tests.push(() => false)
      continue
    }
    const [, keyword, op, rest] = match
    if (keyword === 'Continue') continues = true
    if (ACTIONS.has(keyword)) continue
    tests.push(compileCondition(keyword, op, [...rest.matchAll(VALUE)].map((v) => v[1] ?? v[2])))
  }
  return { block, hide: block.action === 'Hide', continues, tests }
}

function compileCondition(keyword: string, op: string | undefined, values: string[]): Test {
  if (keyword === 'BaseType') {
    const list = stringTest(op, values)
    return (item) => list([item.name])
  }
  if (keyword === 'Class') {
    const list = stringTest(op, values)
    return (item) => item.classes.length > 0 && list(item.classes)
  }
  if (keyword === 'Rarity') return rarityTest(op, values)
  if (keyword in NUMBERS) {
    const value = NUMBERS[keyword]
    const test = numberTest(op, values)
    return () => test(value)
  }
  if (values.length === 1 && (values[0] === 'True' || values[0] === 'False')) {
    // Corrupted, Mirrored, Identified, AnyEnchantment, AlwaysShow...: all false on a plain drop.
    const wanted = values[0] === 'True'
    const negate = op === '!=' || op === '!'
    return () => (wanted === false) !== negate
  }
  return () => false
}

/** BaseType / Class lists: no operator or = is "contains", == is "equals", ! and != negate them. */
function stringTest(op: string | undefined, values: string[]): (candidates: string[]) => boolean {
  if (op === '==' || op === '!=') {
    const set = new Set(values)
    const negate = op === '!='
    return (candidates) => candidates.some((c) => set.has(c)) !== negate
  }
  const negate = op === '!'
  return (candidates) => candidates.some((c) => values.some((v) => c.includes(v))) !== negate
}

function rarityTest(op: string | undefined, values: string[]): Test {
  const ranks = values.map((v) => RARITIES.indexOf(v as Rarity)).filter((r) => r >= 0)
  const compare = numberTest(op, ranks.map(String))
  return (item) => compare(RARITIES.indexOf(item.rarity))
}

function numberTest(op: string | undefined, values: string[]): (actual: number) => boolean {
  const numbers = values.filter((v) => v !== '').map(Number).filter((n) => Number.isFinite(n))
  if (numbers.length === 0) return () => false
  const first = numbers[0]
  switch (op) {
    case '<':
      return (a) => a < first
    case '<=':
      return (a) => a <= first
    case '>':
      return (a) => a > first
    case '>=':
      return (a) => a >= first
    case '!=':
    case '!':
      return (a) => !numbers.includes(a)
    default:
      return (a) => numbers.includes(a)
  }
}

/** Drops a trailing # comment that is not inside quotes. */
export function stripComment(line: string): string {
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') quoted = !quoted
    else if (ch === '#' && !quoted) return line.slice(0, i)
  }
  return line
}

/**
 * The item classes the filter gives each name. The blocks of the item's own section (a tiered
 * $type) are trusted first: a name also sits in mixed blocks (e.g. exceptional bases, whose Class
 * list covers every gear class) that say nothing about its class. Without a section block, the
 * classes every block naming it agrees on are used. Empty means unknown: Class conditions then fail.
 */
export function buildClassIndex(doc: FilterDocument, sectionTypes: Set<string>): (name: string) => string[] {
  const classesOf = new Map<FilterBlock, string[] | null>()
  for (const block of doc.blocks) {
    let classes: string[] | null = null
    for (const raw of doc.lines.slice(block.start + 1, block.end)) {
      const match = /^\s*Class\s*(==|=)?\s*(.*)$/.exec(stripComment(raw.replace(/^\s*#/, '')))
      if (match) classes = [...(classes ?? []), ...[...match[2].matchAll(VALUE)].map((v) => v[1] ?? v[2])]
    }
    classesOf.set(block, classes)
  }

  const byName = new Map<string, FilterBlock[]>()
  for (const block of doc.blocks) {
    for (const name of block.baseTypes) {
      const list = byName.get(name)
      if (list) list.push(block)
      else byName.set(name, [block])
    }
  }

  const cache = new Map<string, string[]>()
  return (name) => {
    const cached = cache.get(name)
    if (cached) return cached
    const blocks = byName.get(name) ?? []
    const section = blocks.filter((b) => b.type !== null && sectionTypes.has(b.type))
    let result: string[]
    if (section.length > 0) {
      result = [...new Set(section.flatMap((b) => classesOf.get(b) ?? []))]
    } else {
      const lists = blocks.map((b) => classesOf.get(b)).filter((c): c is string[] => c !== null && c !== undefined)
      result = lists.length === 0 ? [] : lists.reduce((acc, list) => acc.filter((c) => list.includes(c)))
      result = [...new Set(result)]
    }
    cache.set(name, result)
    return result
  }
}
