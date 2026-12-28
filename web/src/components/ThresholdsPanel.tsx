import { createDefaultSettings, GENERAL_PROFILE, UNIQUES_PROFILE, type TierProfile, type TierSettings } from '../core/tierSettings.ts'
import { type CurrencyUnit, UNITS, unitShortName } from '../core/units.ts'

interface Props {
  settings: TierSettings
  onChange: (settings: TierSettings) => void
}

export function ThresholdsPanel({ settings, onChange }: Props) {
  const setProfile = (name: string, profile: TierProfile) =>
    onChange({ ...settings, profiles: { ...settings.profiles, [name]: profile } })

  return (
    <div className="grid gap-8 md:grid-cols-2">
      <section>
        <h3 className="text-base font-semibold">เกณฑ์ราคา: ของทั่วไป</h3>
        <p className="mb-3 text-sm text-zinc-400">
          Currency, Essence, Omen, Rune, Soul Core, Idol, Catalyst, Liquid Emotion, Fragment, Tablet, Lineage Gem,
          Forgemark — ราคาถึงเกณฑ์ไหนก็ไปอยู่ tier นั้น และได้สี/เสียงของ tier นั้นใน Filter ต้นแบบ
        </p>
        <ProfileEditor profile={settings.profiles[GENERAL_PROFILE]} onChange={(p) => setProfile(GENERAL_PROFILE, p)} />
      </section>

      <section>
        <h3 className="text-base font-semibold">เกณฑ์ราคา: Unique</h3>
        <p className="mb-3 text-sm text-zinc-400">
          Filter แยก Unique ได้แค่ตาม base type จึงใช้ราคา Unique ที่แพงที่สุดของ base นั้น
        </p>
        <ProfileEditor profile={settings.profiles[UNIQUES_PROFILE]} onChange={(p) => setProfile(UNIQUES_PROFILE, p)} />

        <h3 className="mt-6 text-base font-semibold">ตัวเลือก</h3>
        <label className="mt-2 flex items-center gap-2 text-sm">
          Unique / Tablet ต้องมีคนขายอย่างน้อย
          <input
            type="number"
            min={0}
            className="input w-20"
            value={settings.minListings}
            onChange={(e) => {
              const value = e.target.valueAsNumber
              if (Number.isFinite(value) && value >= 0) onChange({ ...settings, minListings: Math.floor(value) })
            }}
          />
          ชิ้น (กันราคาปลอม)
        </label>
        <label className="mt-2 flex items-center gap-2 text-sm">
          Currency / Rune / Omen ต้องซื้อขายอย่างน้อย
          <input
            type="number"
            min={0}
            step="any"
            className="input w-20"
            value={settings.minTraded}
            onChange={(e) => {
              const value = e.target.valueAsNumber
              if (Number.isFinite(value) && value >= 0) onChange({ ...settings, minTraded: value })
            }}
          />
          ชิ้น (น้อยกว่านี้คง tier เดิม)
        </label>
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1 accent-amber-500"
            checked={settings.unpricedToLowest}
            onChange={(e) => onChange({ ...settings, unpricedToLowest: e.target.checked })}
          />
          ของที่ poe.ninja ไม่มีราคา → ย้ายไป tier ต่ำสุด (ปกติจะคง tier เดิมของ Filter ต้นแบบ)
        </label>

        <h3 className="mt-6 text-base font-semibold">กันของแพงโดนซ่อน</h3>
        <label className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          แจ้งเตือนเมื่อของราคา ≥
          <input
            type="number"
            min={0}
            step="any"
            className="input w-20"
            value={settings.hiddenWarnMin}
            onChange={(e) => {
              const value = e.target.valueAsNumber
              if (Number.isFinite(value) && value >= 0) onChange({ ...settings, hiddenWarnMin: value })
            }}
          />
          <select
            className="input w-20"
            value={settings.hiddenWarnUnit}
            onChange={(e) => onChange({ ...settings, hiddenWarnUnit: e.target.value as CurrencyUnit })}
          >
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {unitShortName(u)}
              </option>
            ))}
          </select>
          ถูก Filter ซ่อน
        </label>
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1 accent-amber-500"
            checked={settings.rescueHidden}
            onChange={(e) => onChange({ ...settings, rescueHidden: e.target.checked })}
          />
          <span>
            แสดงของพวกนี้เสมอ: เพิ่ม block ไว้บนสุดของไฟล์ ใช้สี/เสียงของ tier ที่ราคาควรได้
            <span className="block text-zinc-400">ปิดถ้าตั้งใจซ่อนเอง (โปรแกรมจะแค่แจ้งเตือน)</span>
          </span>
        </label>

        {settings.locked.length > 0 && (
          <div className="mt-4">
            <div className="text-sm text-zinc-400">ล็อกไว้ ({settings.locked.length}) — คลิกเพื่อปลดล็อก</div>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {settings.locked.map((name) => (
                <button
                  key={name}
                  className="rounded bg-zinc-800 px-2 py-0.5 text-xs hover:bg-zinc-700"
                  onClick={() => onChange({ ...settings, locked: settings.locked.filter((l) => l !== name) })}
                >
                  {name} ×
                </button>
              ))}
            </div>
          </div>
        )}

        <p className="mt-4 text-sm text-zinc-400">
          ไม่ถูกย้ายเสมอ: ของที่มีเสียงเฉพาะของตัวเอง (เช่น Divine, Mirror) และของที่ล็อกไว้ — ทุก tier ยังคง Show/Hide
          ตาม Filter ต้นแบบ
        </p>
        <button className="btn mt-4" onClick={() => onChange({ ...createDefaultSettings(), locked: settings.locked })}>
          คืนค่าเกณฑ์เริ่มต้น
        </button>
      </section>
    </div>
  )
}

function ProfileEditor({ profile, onChange }: { profile: TierProfile; onChange: (p: TierProfile) => void }) {
  const update = (index: number, patch: { min?: number; unit?: CurrencyUnit }) =>
    onChange({ tiers: profile.tiers.map((t, i) => (i === index ? { ...t, ...patch } : t)) })

  return (
    <div className="space-y-2">
      {profile.tiers.map((tier, i) =>
        i === profile.tiers.length - 1 ? (
          <div key={tier.tier} className="flex items-center gap-3 text-sm">
            <span className="w-10 font-semibold">{tier.label}</span>
            <span className="text-zinc-400">ราคาต่ำกว่านั้นทั้งหมด</span>
          </div>
        ) : (
          <div key={tier.tier} className="flex items-center gap-2 text-sm">
            <span className="w-10 font-semibold">{tier.label} ≥</span>
            <input
              type="number"
              min={0}
              step="any"
              className="input w-24"
              value={tier.min ?? ''}
              onChange={(e) => {
                const value = e.target.valueAsNumber
                if (Number.isFinite(value) && value >= 0) update(i, { min: value })
              }}
            />
            <select className="input w-20" value={tier.unit} onChange={(e) => update(i, { unit: e.target.value as CurrencyUnit })}>
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {unitShortName(u)}
                </option>
              ))}
            </select>
          </div>
        ),
      )}
    </div>
  )
}
