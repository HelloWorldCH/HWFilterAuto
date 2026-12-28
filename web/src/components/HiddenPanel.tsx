import type { HiddenReport } from '../core/audit.ts'
import { formatPrice, type Rates } from '../core/units.ts'

interface Props {
  hidden: HiddenReport[]
  rates: Rates
  warnLabel: string
}

/** The valuable items the template would hide, why, and what the written file does about it. */
export function HiddenPanel({ hidden, rates, warnLabel }: Props) {
  if (hidden.length === 0) {
    return <p className="text-sm text-emerald-400">ไม่พบของราคา ≥ {warnLabel} ที่ถูก Filter ซ่อน</p>
  }
  return (
    <div>
      <p className="mb-3 text-sm text-zinc-400">
        ของราคา ≥ {warnLabel} ที่ Filter ต้นแบบจะซ่อน (จำลองของดรอปปกติในแมพ area level 80 แล้วไล่ block จากบนลงล่างแบบเดียวกับเกม)
        — ถ้าไม่ได้ตั้งใจ แก้ใน FilterBlade ให้ tier หรือ block ที่บอกไว้เป็น Show หรือปล่อยให้ตัวเลือก "แสดงของพวกนี้เสมอ" ช่วย
      </p>
      <div className="max-h-[60vh] overflow-auto rounded border border-zinc-800">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-zinc-900 text-left text-zinc-400">
            <tr>
              <th className="px-3 py-2 font-medium">ไอเทม</th>
              <th className="px-3 py-2 font-medium">ราคา</th>
              <th className="px-3 py-2 font-medium">ซ่อนโดย</th>
              <th className="px-3 py-2 font-medium">ผล</th>
            </tr>
          </thead>
          <tbody>
            {hidden.map((h) => (
              <tr key={`${h.rarity}|${h.name}`} className="border-t border-zinc-800/70 align-top">
                <td className="px-3 py-2">
                  <div className="font-medium">{h.name}</div>
                  <div className="text-xs text-zinc-500">
                    {h.typeLabel}
                    {h.price.source !== h.name && ` · ${h.price.source}`}
                  </div>
                </td>
                <td className="px-3 py-2 whitespace-nowrap tabular-nums">{formatPrice(rates, h.price.divine)}</td>
                <td className="px-3 py-2">
                  <div className="text-xs text-zinc-400">
                    {h.reason === 'OwnBlock'
                      ? 'tier ของมันเองตั้งเป็น Hide'
                      : h.reason === 'NotInFilter'
                        ? 'ไม่มีชื่อใน Filter ต้นแบบ และ block ทั่วไปซ่อนไว้'
                        : 'block อื่นที่อยู่ก่อนซ่อนไว้'}{' '}
                    · บรรทัด {h.hiddenByLine}
                  </div>
                  <code className="text-xs break-all text-zinc-300">{h.hiddenByHeader}</code>
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {h.rescued ? (
                    <span className="text-emerald-400">แสดงแล้ว (สีของ {h.rescueTier || 'block เดิม'})</span>
                  ) : (
                    <span className="text-red-400">
                      ยังถูกซ่อน
                      {h.reason === 'NotInFilter' && <span className="block text-xs">อัปเดต Filter ต้นแบบจาก FilterBlade</span>}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
