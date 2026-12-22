// A loot filter kept as its lines, so that everything not changed is written back byte for byte.
// Port of HWFilterAuto.Core/Filter/FilterDocument.cs and FilterBlock.cs: keep the two in step.

export const HEADER_START = '# [HWFilterAuto]'
export const HEADER_END = '# [/HWFilterAuto]'
export const SAFETY_START = '# [HWFilterAuto safety]'
export const SAFETY_END = '# [/HWFilterAuto safety]'

/** The look of a block in game, read from its Set...Color lines (r, g, b, a 0-255). */
export interface BlockStyle {
  text?: [number, number, number, number]
  background?: [number, number, number, number]
  border?: [number, number, number, number]
}

/** One Show/Hide block, commented out or not, with the NeverSink $type/$tier tags of its first line. */
export interface FilterBlock {
  /** Index of the Show/Hide line. */
  start: number
  /** Index one past the block's last line. */
  end: number
  /** The whole block is commented out (#Show ...): NeverSink leaves an empty tier like this. */
  commented: boolean
  action: 'Show' | 'Hide' | 'Minimal'
  type: string | null
  tier: string | null
  /** Index of the BaseType == line, or -1. */
  baseTypeLine: number
  baseTypes: string[]
  /** The block plays its own sound file: a style the player set by hand. */
  hasCustomSound: boolean
  style: BlockStyle
}

const HEADER = /^\s*(?<c>#\s*)?(?<action>Show|Hide|Minimal)(?=\s|$)/
const COMMENTED_HEADER = /^(?<ws>\s*)#\s*(?<action>Show|Hide|Minimal)(\s+|$)/
const SEPARATOR = /^\s*#\s*[=-]{3,}/
const TYPE_TAG = /\$type->(\S+)/
const TIER_TAG = /\$tier->(\S+)/
const BASETYPE_EXACT = /^\s*#?\s*BaseType\s*==\s*(?<rest>.*)$/
const CLASS_LINE = /^\s*Class\b/
const LEADING_WS = /^\s*/
const QUOTED = /"([^"]*)"/g
const COLOR = /^\s*#?\s*Set(Text|Background|Border)Color\s+(\d+)\s+(\d+)\s+(\d+)(?:\s+(\d+))?/

export class FilterDocument {
  lines: string[]
  readonly newLine: string
  readonly hasBom: boolean
  blocks: FilterBlock[]

  private constructor(lines: string[], newLine: string, hasBom: boolean) {
    this.lines = lines
    this.newLine = newLine
    this.hasBom = hasBom
    this.blocks = parseBlocks(lines)
  }

  static fromBytes(bytes: Uint8Array): FilterDocument {
    const bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bom ? bytes.subarray(3) : bytes)
    return FilterDocument.fromText(text, bom)
  }

  static fromText(text: string, hasBom = false): FilterDocument {
    const newLine = text.includes('\r\n') ? '\r\n' : '\n'
    const lines = text.split('\n').map((l) => l.replace(/\r+$/, ''))
    return new FilterDocument(lines, newLine, hasBom)
  }

  toText(): string {
    return this.lines.join(this.newLine)
  }

  toBytes(): Uint8Array {
    const body = new TextEncoder().encode(this.toText())
    if (!this.hasBom) return body
    const result = new Uint8Array(body.length + 3)
    result.set([0xef, 0xbb, 0xbf])
    result.set(body, 3)
    return result
  }

  /** Every name on any BaseType == line of the filter, in any block. */
  allBaseTypeNames(): Set<string> {
    return new Set(this.blocks.flatMap((b) => b.baseTypes))
  }

  /**
   * Gives each block in `updates` a new BaseType list. A block that gets names is uncommented if it
   * was commented out; a block left with no names is commented out, because a live block without its
   * BaseType line would catch every item of its class.
   */
  applyBaseTypes(updates: Map<FilterBlock, string[]>): void {
    if (updates.size === 0) return
    const result: string[] = []
    let cursor = 0
    for (const [block, names] of [...updates].sort((a, b) => a[0].start - b[0].start)) {
      result.push(...this.lines.slice(cursor, block.start))
      result.push(...this.rewriteBlock(block, names))
      cursor = block.end
    }
    result.push(...this.lines.slice(cursor))
    this.lines = result
    this.blocks = parseBlocks(this.lines)
  }

  /** Puts this program's note at the top of the file, replacing the one an earlier run left. */
  setGeneratedHeader(noteLines: string[]): void {
    const startIndex = this.lines.findIndex((l) => l.trim() === HEADER_START)
    if (startIndex >= 0) {
      let endIndex = -1
      for (let i = startIndex; i < this.lines.length; i++) {
        if (this.lines[i].trim() === HEADER_END) {
          endIndex = i
          break
        }
      }
      if (endIndex >= 0) {
        let count = endIndex - startIndex + 1
        if (endIndex + 1 < this.lines.length && this.lines[endIndex + 1].length === 0) count++
        this.lines.splice(startIndex, count)
      }
    }
    this.lines.splice(0, 0, HEADER_START, ...noteLines.map((l) => '# ' + l), HEADER_END, '')
    this.blocks = parseBlocks(this.lines)
  }

  /** Removes the safety blocks an earlier run put in, so a generated file can be used as a template. */
  removeSafetyRegion(): void {
    const startIndex = this.lines.findIndex((l) => l.trim().startsWith(SAFETY_START))
    if (startIndex < 0) return
    let endIndex = -1
    for (let i = startIndex; i < this.lines.length; i++) {
      if (this.lines[i].trim() === SAFETY_END) {
        endIndex = i
        break
      }
    }
    if (endIndex < 0) return
    let count = endIndex - startIndex + 1
    if (endIndex + 1 < this.lines.length && this.lines[endIndex + 1].length === 0) count++
    this.lines.splice(startIndex, count)
    this.blocks = parseBlocks(this.lines)
  }

  /** Puts lines at the very top of the file (the safety blocks, so that they win over every other block). */
  insertAtTop(lines: string[]): void {
    this.lines.splice(0, 0, ...lines)
    this.blocks = parseBlocks(this.lines)
  }

  private rewriteBlock(block: FilterBlock, names: string[]): string[] {
    const source = this.lines.slice(block.start, block.end)

    if (names.length === 0) {
      const out: string[] = []
      source.forEach((line, i) => {
        if (block.start + i === block.baseTypeLine) return
        out.push(block.commented ? line : '#' + line)
      })
      return out
    }

    const body = source.map((line, i) =>
      i === 0 ? (block.commented ? uncommentHeader(line) : line) : block.commented ? uncomment(line) : line,
    )

    const baseTypeIndex = block.baseTypeLine - block.start
    if (baseTypeIndex > 0) {
      const indent = LEADING_WS.exec(body[baseTypeIndex])![0]
      body[baseTypeIndex] = indent + formatBaseType(names)
    } else {
      // Body lines share one indent (a tab in NeverSink filters, none in some FilterBlade exports).
      const indent = body.length > 1 ? LEADING_WS.exec(body[1])![0] : '\t'
      let insertAt = 1
      for (let i = 1; i < body.length; i++) {
        if (CLASS_LINE.test(body[i])) insertAt = i + 1
      }
      body.splice(insertAt, 0, indent + formatBaseType(names))
    }
    return body
  }
}

/** Ordinal (UTF-16 code unit) order, as NeverSink writes its lists and as the .NET version sorts. */
export function ordinalCompare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

export function formatBaseType(names: Iterable<string>): string {
  const sorted = [...new Set(names)].sort(ordinalCompare)
  return 'BaseType == ' + sorted.map((n) => `"${n}"`).join(' ')
}

function uncommentHeader(line: string): string {
  return line.replace(COMMENTED_HEADER, (_m, ws: string, action: string) => `${ws}${action} `)
}

export function uncomment(line: string): string {
  const hash = line.indexOf('#')
  if (hash < 0 || line.slice(0, hash).trim().length !== 0) return line
  return line.slice(0, hash) + line.slice(hash + 1)
}

function parseBlocks(lines: string[]): FilterBlock[] {
  const blocks: FilterBlock[] = []
  let i = 0
  while (i < lines.length) {
    const header = HEADER.exec(lines[i])
    if (!header) {
      i++
      continue
    }

    let end = i + 1
    while (
      end < lines.length &&
      lines[end].trim().length !== 0 &&
      !HEADER.test(lines[end]) &&
      !SEPARATOR.test(lines[end])
    ) {
      end++
    }

    const type = TYPE_TAG.exec(lines[i])
    const tier = TIER_TAG.exec(lines[i])
    const block: FilterBlock = {
      start: i,
      end,
      commented: header.groups!.c !== undefined,
      action: header.groups!.action as FilterBlock['action'],
      type: type ? type[1] : null,
      tier: tier ? tier[1] : null,
      baseTypeLine: -1,
      baseTypes: [],
      hasCustomSound: false,
      style: {},
    }

    for (let k = i + 1; k < end; k++) {
      const line = lines[k]
      if (block.baseTypeLine < 0) {
        const baseType = BASETYPE_EXACT.exec(line)
        if (baseType) {
          block.baseTypeLine = k
          for (const m of baseType.groups!.rest.matchAll(QUOTED)) block.baseTypes.push(m[1])
        }
      }
      if (line.includes('CustomAlertSound')) block.hasCustomSound = true
      const color = COLOR.exec(line)
      if (color) {
        const rgba: [number, number, number, number] = [
          Number(color[2]),
          Number(color[3]),
          Number(color[4]),
          color[5] === undefined ? 255 : Number(color[5]),
        ]
        const key = color[1] === 'Text' ? 'text' : color[1] === 'Background' ? 'background' : 'border'
        block.style[key] = rgba
      }
    }

    blocks.push(block)
    i = end
  }
  return blocks
}

export function isShown(block: FilterBlock): boolean {
  return !block.commented && block.action !== 'Hide'
}
