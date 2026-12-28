import { useMemo, useState } from 'react'
import type { TierChange } from '../core/retier.ts'
import type { TierSettings } from '../core/tierSettings.ts'
import { formatPrice, type Rates } from '../core/units.ts'
import { TierBadge } from './TierBadge.tsx'

const KINDS = [
  { value: 'moved', label: 'เฉพาะที่ย้าย tier' },
  { value: 'priced', label: 'ทุกอย่างที่มีราคา' },
  { value: 'noprice', label: 'ไม่มีราคา (คง tier เดิม)' },
  { value: 'locked', label: 'ล็อกไว้' },
  { value: 'thin', label: 'ซื้อขายน้อย (คง tier เดิม)' },
  { value: 'all', label: 'ทั้งหมด' },
] as const

type Kind = (typeof KINDS)[number]['value']

interface Props {
  changes: TierChange[]
  rates: Rates
  settings: TierSettings
  /** Names a safety block shows although the template would hide them. */
  rescued: Set<string>
  onToggleLock: (name: string) => void
}

export function ResultsTable({ changes, rates, settings, rescued, onToggleLock }: Props) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [kind, setKind] = useState<Kind>('moved')
  const [priceAsc, setPriceAsc] = useState(false)

  const categories = useMemo(() => [...new Set(changes.map((c) => c.typeLabel))], [changes])
  const locked = useMemo(() => new Set(settings.locked.map((l) => l.toLowerCase())), [settings.locked])

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return changes
      .filter((c) => {
        if (kind === 'moved' && c.kind !== 'Moved') return false
        if (kind === 'priced' && !c.price) return false
        if (kind === 'noprice' && c.kind !== 'NoPrice') return false
        if (kind === 'locked' && c.kind !== 'Locked') return false
        if (kind === 'thin' && c.kind !== 'ThinVolume') return false
        if (category && c.typeLabel !== category) return false
        return !needle || c.name.toLowerCase().includes(needle)
      })
      .sort((a, b) => {
        const diff = (a.price?.divine ?? -1) - (b.price?.divine ?? -1)
        return priceAsc ? diff : -diff
      })
  }, [changes, search, category, kind, priceAsc])

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input className="input w-56" placeholder="ค้นหาชื่อไอเทม" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">ทุกหมวด</option>
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select className="input" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
        <span className="text-sm text-zinc-400">
          {rows.length} จาก {changes.length} รายการ
        </span>
      </div>

      <div className="max-h-[60vh] overflow-auto rounded border border-zinc-800">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-zinc-900 text-left text-zinc-400">
            <tr>
              <th className="px-3 py-2 font-medium">หมวด</th>
              <th className="px-3 py-2 font-medium">ไอเทม</th>
              <th className="cursor-pointer px-3 py-2 font-medium select-none" onClick={() => setPriceAsc(!priceAsc)}>
                ราคา {priceAsc ? '▲' : '▼'}
              </th>
              <th className="px-3 py-2 font-medium">tier เดิม → ใหม่</th>
              <th className="px-3 py-2 font-medium">ราคามาจาก</th>
              <th className="px-3 py-2 font-medium" title="ล็อกไม่ให้โปรแกรมย้าย tier">ล็อก</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={`${c.type}|${c.name}`} className="border-t border-zinc-800/70 hover:bg-zinc-900/60">
                <td className="px-3 py-1.5 whitespace-nowrap text-zinc-400">{c.typeLabel}</td>
                <td className="px-3 py-1.5">{c.name}</td>
                <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{c.price ? formatPrice(rates, c.price.divine) : '—'}</td>
                <td className="px-3 py-1.5 whitespace-nowrap">
                  {c.kind === 'Moved' ? (
                    <span className="inline-flex items-center gap-1.5">
                      <TierBadge label={c.oldTier} style={c.oldStyle} shown />
                      <span className="text-zinc-500">→</span>
                      <TierBadge label={c.newTier} style={c.newStyle} shown={c.newShown} />
                      {!c.newShown && <span className="text-xs text-zinc-500">ซ่อน</span>}
                      {rescued.has(c.name) && <span className="text-xs text-amber-400" title="Filter ต้นแบบซ่อนไว้ แต่ block กันซ่อนแสดงให้">กันซ่อน</span>}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5">
                      <TierBadge label={c.newTier} style={c.newStyle} shown={c.newShown} />
                      <span className="text-xs text-zinc-500">
                        {c.kind === 'Same'
                          ? 'ตรงแล้ว'
                          : c.kind === 'NoPrice'
                            ? 'ไม่มีราคา'
                            : c.kind === 'ThinVolume'
                              ? 'ซื้อขายน้อย'
                              : 'ไม่ย้าย'}
                        {!c.newShown && ' · ซ่อน'}
                        {rescued.has(c.name) && ' · กันซ่อน'}
                      </span>
                    </span>
                  )}
                </td>
                <td className="px-3 py-1.5 text-zinc-400">
                  {c.price && (c.price.source === c.name ? c.price.category : `${c.price.source} (${c.price.category})`)}
                  {c.kind === 'ThinVolume' && c.price?.traded !== undefined && (
                    <span className="text-amber-300/80" title="ราคานี้มาจากการซื้อขายแค่ไม่กี่ครั้ง อาจเป็นราคาปลอม จึงไม่ย้าย tier">
                      {' '}
                      · ซื้อขายแค่ ~{c.price.traded.toFixed(1)} ชิ้น
                    </span>
                  )}
                </td>
                <td className="px-3 py-1.5 text-center">
                  <button
                    className={`rounded p-1 ${locked.has(c.name.toLowerCase()) ? 'text-amber-400' : 'text-zinc-600 hover:text-zinc-300'}`}
                    title={locked.has(c.name.toLowerCase()) ? 'ปลดล็อก' : 'ล็อกไม่ให้ย้าย (มีผลตอนสร้างครั้งถัดไป)'}
                    aria-pressed={locked.has(c.name.toLowerCase())}
                    onClick={() => onToggleLock(c.name)}
                  >
                    <LockIcon closed={locked.has(c.name.toLowerCase())} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function LockIcon({ closed }: { closed: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d={closed ? 'M8 11V7a4 4 0 0 1 8 0v4' : 'M8 11V7a4 4 0 0 1 7.5-2'} strokeLinecap="round" />
    </svg>
  )
}
