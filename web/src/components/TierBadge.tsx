import type { BlockStyle } from '../core/filterDocument.ts'

const rgba = (c?: [number, number, number, number]) => (c ? `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${c[3] / 255})` : undefined)

/** A tier label drawn in the colours the item gets in game, struck through when the tier is hidden. */
export function TierBadge({ label, style, shown }: { label: string; style: BlockStyle; shown: boolean }) {
  return (
    <span
      title={shown ? 'แสดงในเกม' : 'ซ่อนในเกม'}
      className={`inline-block min-w-9 rounded px-1.5 py-0.5 text-center text-xs font-semibold ${shown ? '' : 'line-through opacity-50'}`}
      style={{
        color: rgba(style.text) ?? '#c8c8c8',
        backgroundColor: rgba(style.background) ?? 'rgba(0, 0, 0, 0.8)',
        border: `1px solid ${rgba(style.border) ?? 'rgba(255, 255, 255, 0.15)'}`,
      }}
    >
      {label}
    </span>
  )
}
