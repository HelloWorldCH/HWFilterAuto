import { useCallback, useEffect, useRef, useState } from 'react'
import { HiddenPanel } from './components/HiddenPanel.tsx'
import { ResultsTable } from './components/ResultsTable.tsx'
import { ThresholdsPanel } from './components/ThresholdsPanel.tsx'
import { hiddenWarnLabel } from './core/audit.ts'
import { HEADER_START } from './core/filterDocument.ts'
import { defaultOutputName, type GenerateResult, generateFilter } from './core/generate.ts'
import { getLeagues, getPriceBook, type LeagueInfo, type PriceBook } from './core/prices.ts'
import type { TierSettings } from './core/tierSettings.ts'
import { formatNumber, formatPrice, toDivine } from './core/units.ts'
import { TOLERANCE } from './core/retier.ts'
import {
  download,
  type FolderFile,
  folderSupported,
  hasPermission,
  listFilters,
  loadSavedFolder,
  pickFolder,
  readFile,
  readFirstLine,
  requestPermission,
  writeFile,
} from './lib/folder.ts'
import { getLog, log, logError, logReport, subscribeLog } from './lib/log.ts'
import { loadPrefs, savePrefs } from './lib/storage.ts'

const REPO = 'https://github.com/HelloWorldCH/HWFilterAuto'
const PRICE_REUSE_MS = 10 * 60 * 1000

interface Template {
  name: string
  /** Set for a file picked from the folder: read again at every run, so edits are picked up. */
  handle?: FileSystemFileHandle
  /** Set for a file dropped or chosen by the file input. */
  bytes?: Uint8Array
}

type Tab = 'results' | 'settings' | 'unknown' | 'hidden' | 'log'

interface Outcome {
  result: GenerateResult
  outputName: string
  savedToFolder: boolean
}

export default function App() {
  const [initial] = useState(loadPrefs)
  const [settings, setSettings] = useState<TierSettings>(initial.settings)
  const [leagues, setLeagues] = useState<LeagueInfo[]>([])
  const [league, setLeague] = useState(initial.league ?? '')
  const [outputName, setOutputName] = useState(initial.outputName ?? '')
  const [templateName, setTemplateName] = useState(initial.templateName)

  const [folder, setFolder] = useState<FileSystemDirectoryHandle | null>(null)
  const [folderReady, setFolderReady] = useState(false)
  const [folderFiles, setFolderFiles] = useState<FolderFile[]>([])
  const [template, setTemplate] = useState<Template | null>(null)
  const [dragging, setDragging] = useState(false)

  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [warnings, setWarnings] = useState<string[]>([])
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [tab, setTab] = useState<Tab>('settings')
  const [logLines, setLogLines] = useState(getLog)
  useEffect(() => subscribeLog(setLogLines), [])
  const pricesRef = useRef<PriceBook | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    savePrefs({ settings, league, outputName, templateName })
  }, [settings, league, outputName, templateName])

  // Leagues from poe.ninja.
  useEffect(() => {
    getLeagues()
      .then((list) => {
        log(`leagues: ${list.map((l) => l.name).join(', ')}`)
        setLeagues(list)
        setLeague((saved) =>
          list.some((l) => l.name === saved) ? saved : ((list.find((l) => !l.old && !l.hardcore) ?? list[0])?.name ?? ''),
        )
      })
      .catch((e) => {
        logError('leagues', e)
        setError(`โหลดรายชื่อลีคจาก poe.ninja ไม่ได้: ${e instanceof Error ? e.message : e}`)
      })
  }, [])

  const chooseTemplate = useCallback((next: Template) => {
    setTemplate(next)
    setTemplateName(next.name)
    setOutputName(defaultOutputName(next.name))
  }, [])

  const openFolder = useCallback(
    async (dir: FileSystemDirectoryHandle) => {
      const files = await listFilters(dir)
      log(`folder ${dir.name}: ${files.length} filters`)
      setFolder(dir)
      setFolderReady(true)
      setFolderFiles(files)
      const keep =
        files.find((f) => f.name === templateName) ?? files.find((f) => !/_auto\.filter$/i.test(f.name)) ?? files[0]
      if (keep) {
        setTemplate({ name: keep.name, handle: keep.handle })
        setTemplateName(keep.name)
        setOutputName((current) => current || defaultOutputName(keep.name))
      }
    },
    [templateName],
  )

  // The folder chosen on an earlier visit: reopened at once if the browser still allows it.
  const restored = useRef(false)
  useEffect(() => {
    if (restored.current) return
    restored.current = true
    void loadSavedFolder().then(async (saved) => {
      if (!saved) return
      setFolder(saved)
      if (await hasPermission(saved)) await openFolder(saved)
    })
  }, [openFolder])

  const onPickFolder = async () => {
    setError('')
    try {
      await openFolder(await pickFolder())
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) {
        logError('open folder', e)
        setError(`เปิดโฟลเดอร์ไม่ได้: ${e}`)
      }
    }
  }

  const onReconnect = async () => {
    if (folder && (await requestPermission(folder))) await openFolder(folder)
  }

  const onFile = async (file: File | undefined) => {
    if (!file) return
    chooseTemplate({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })
  }

  const onGenerate = async () => {
    setError('')
    setWarnings([])
    if (!template) return setError('ยังไม่ได้เลือก Filter ต้นแบบ')
    if (!league) return setError('ยังไม่ได้เลือกลีค')
    let name = outputName.trim()
    if (!name || /[\\/:*?"<>|]/.test(name)) return setError('ชื่อไฟล์ที่จะสร้างไม่ถูกต้อง')
    if (!/\.filter$/i.test(name)) name += '.filter'

    const target = folder !== null && folderReady ? folder : null
    if (target && !(await confirmOverwrite(target, name, template.name))) return

    setBusy(true)
    log(
      `generate ${template.name} -> ${name} | league ${league} | unique >= ${settings.minListings} listings, exchange >= ${settings.minTraded} traded | warn >= ${hiddenWarnLabel(settings)} | safety ${settings.rescueHidden ? 'on' : 'off'} | locked ${settings.locked.length} | ${target ? 'folder' : 'download'}`,
    )
    try {
      const bytes = template.handle ? await readFile(template.handle) : template.bytes!
      let prices = pricesRef.current
      if (!prices || prices.league !== league || Date.now() - prices.fetchedAt > PRICE_REUSE_MS) {
        setStatus('กำลังดึงราคาจาก poe.ninja…')
        prices = await getPriceBook(league, undefined, setStatus)
        pricesRef.current = prices
        log(`prices ${league}: ${prices.exchange.length} exchange, ${prices.listings.length} listings${prices.warnings.length ? ` | warnings: ${prices.warnings.join('; ')}` : ''}`)
      }
      setWarnings(prices.warnings)

      setStatus('กำลังสร้าง Filter…')
      const result = generateFilter(bytes, template.name, prices, settings)
      const thin = result.retier.changes.filter((c) => c.kind === 'ThinVolume')
      log(
        `built ${result.bytes.length} bytes: moved ${result.retier.moved}, thin ${thin.length}, hidden ${result.hidden.length} (${result.hidden.filter((h) => h.rescued).length} rescued)`,
      )
      for (const h of result.hidden)
        log(`  hidden ${h.name} ${formatPrice(prices.rates, h.price.divine)} [${h.reason}] line ${h.hiddenByLine}: ${h.hiddenByHeader} -> ${h.rescued ? `shown as ${h.rescueTier}` : 'HIDDEN'}`)
      if (target) {
        if (name.toLowerCase() === template.name.toLowerCase()) await writeFile(target, `${name}.bak`, bytes)
        await writeFile(target, name, result.bytes)
        setFolderFiles(await listFilters(target))
      } else {
        download(name, result.bytes)
      }
      setOutcome({ result, outputName: name, savedToFolder: target !== null })
      setStatus('')
      setTab('results')
    } catch (e) {
      setStatus('')
      logError('generate', e)
      setError(`ผิดพลาด: ${e instanceof Error ? e.message : e} (รายละเอียดในแท็บ Log)`)
    } finally {
      setBusy(false)
    }
  }

  const toggleLock = (name: string) => {
    const has = settings.locked.some((l) => l.toLowerCase() === name.toLowerCase())
    setSettings({
      ...settings,
      locked: has ? settings.locked.filter((l) => l.toLowerCase() !== name.toLowerCase()) : [...settings.locked, name],
    })
  }

  const rates = outcome?.result.prices.rates
  const hidden = outcome?.result.hidden ?? []
  const stillHidden = hidden.filter((h) => !h.rescued)
  const rescuedNames = new Set(hidden.filter((h) => h.rescued).map((h) => h.name))
  const warnLabel = hiddenWarnLabel(settings)
  const unknownHidden = new Set(hidden.filter((h) => h.reason === 'NotInFilter').map((h) => h.name))
  const warnDivine = rates ? toDivine(rates, settings.hiddenWarnMin, settings.hiddenWarnUnit) * (1 - TOLERANCE) : 0

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-amber-400">HWFilterAuto</h1>
          <p className="mt-1 text-zinc-300">
            จัด tier ของใน Loot Filter ของ Path of Exile 2 ใหม่ตามราคาจริงของลีค (poe.ninja) — สีและเสียงยังเป็นของ Filter
            ต้นแบบทั้งหมด
          </p>
        </div>
        <nav className="flex gap-4 text-sm text-zinc-400">
          <a className="hover:text-amber-400" href={`${REPO}#readme`} target="_blank" rel="noreferrer">
            วิธีใช้
          </a>
          <a className="hover:text-amber-400" href={`${REPO}/releases/latest`} target="_blank" rel="noreferrer">
            โปรแกรม exe
          </a>
          <a className="hover:text-amber-400" href={REPO} target="_blank" rel="noreferrer">
            GitHub
          </a>
        </nav>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        {/* Step 1: template */}
        <section className="card">
          <h2 className="step">1. Filter ต้นแบบ</h2>
          {folderSupported && (
            <div className="mb-3">
              {folder && folderReady ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm text-zinc-400">
                    โฟลเดอร์: <span className="text-zinc-200">{folder.name}</span>
                    <button className="link" onClick={onPickFolder}>
                      เปลี่ยน
                    </button>
                  </div>
                  <select
                    className="input w-full"
                    value={template?.handle ? template.name : ''}
                    onChange={(e) => {
                      const file = folderFiles.find((f) => f.name === e.target.value)
                      if (file) chooseTemplate({ name: file.name, handle: file.handle })
                    }}
                  >
                    <option value="" disabled>
                      เลือก Filter…
                    </option>
                    {folderFiles.map((f) => (
                      <option key={f.name} value={f.name}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : folder ? (
                <button className="btn w-full" onClick={onReconnect}>
                  ใช้โฟลเดอร์เดิม: {folder.name}
                </button>
              ) : (
                <button className="btn w-full" onClick={onPickFolder}>
                  เปิดโฟลเดอร์ Filter ของเกม
                </button>
              )}
              <p className="mt-2 text-xs text-zinc-500">
                ปกติคือ Documents\My Games\Path of Exile 2 — เว็บจะอ่าน Filter และบันทึกไฟล์ใหม่ลงโฟลเดอร์นี้ให้เลย
              </p>
            </div>
          )}

          <div
            role="button"
            tabIndex={0}
            className={`flex cursor-pointer flex-col items-center justify-center rounded border-2 border-dashed px-4 py-5 text-center text-sm transition ${
              dragging ? 'border-amber-400 bg-amber-400/10' : 'border-zinc-700 hover:border-zinc-500'
            }`}
            onClick={() => fileInput.current?.click()}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && fileInput.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDragging(false)
              void onFile(e.dataTransfer.files[0])
            }}
          >
            {folderSupported ? 'หรือ ' : ''}ลากไฟล์ .filter มาวาง / คลิกเพื่อเลือกไฟล์
            <input
              ref={fileInput}
              type="file"
              accept=".filter"
              className="hidden"
              onChange={(e) => {
                void onFile(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </div>
          {template && (
            <p className="mt-3 text-sm">
              ต้นแบบ: <span className="font-medium text-amber-300">{template.name}</span>
            </p>
          )}
          {!folderSupported && (
            <p className="mt-2 text-xs text-zinc-500">
              Browser นี้เขียนลงโฟลเดอร์เกมเองไม่ได้ ไฟล์ที่สร้างจะถูกดาวน์โหลด ให้ย้ายไปไว้ใน Documents\My Games\Path of
              Exile 2 (Chrome / Edge ทำให้อัตโนมัติ)
            </p>
          )}
        </section>

        {/* Step 2: league and output */}
        <section className="card">
          <h2 className="step">2. ลีค และไฟล์ที่จะสร้าง</h2>
          <label className="block text-sm text-zinc-400" htmlFor="league">
            ลีค (ราคาจาก poe.ninja)
          </label>
          <select id="league" className="input mt-1 w-full" value={league} onChange={(e) => setLeague(e.target.value)}>
            {leagues.length === 0 && <option value="">กำลังโหลด…</option>}
            {leagues.map((l) => (
              <option key={l.name} value={l.name}>
                {l.displayName}
                {l.old ? ' (ลีคเก่า)' : ''}
              </option>
            ))}
          </select>
          <label className="mt-4 block text-sm text-zinc-400" htmlFor="output">
            ชื่อไฟล์ที่จะสร้าง
          </label>
          <input
            id="output"
            className="input mt-1 w-full"
            value={outputName}
            onChange={(e) => setOutputName(e.target.value)}
            placeholder="ชื่อ_auto.filter"
          />
          <p className="mt-2 text-xs text-zinc-500">
            {folder && folderReady ? 'บันทึกลงโฟลเดอร์ที่เปิดไว้' : 'ไฟล์จะถูกดาวน์โหลด'} · Filter ต้นแบบไม่ถูกแก้ · ไฟล์
            Filter ไม่ถูกส่งขึ้น server (ประมวลผลใน browser)
          </p>
        </section>
      </div>

      {/* Step 3: generate */}
      <div className="mt-5 flex flex-wrap items-center gap-4">
        <button
          className="rounded-lg bg-amber-500 px-6 py-3 text-base font-semibold text-zinc-950 shadow hover:bg-amber-400 disabled:cursor-wait disabled:opacity-60"
          disabled={busy}
          onClick={onGenerate}
        >
          {busy ? 'กำลังทำงาน…' : '3. ดึงราคาและสร้าง Filter'}
        </button>
        <div className="text-sm">
          {status && <span className="text-zinc-300">{status}</span>}
          {error && <span className="text-red-400">{error}</span>}
          {!status && !error && outcome && rates && (
            <span className="text-zinc-300">
              {outcome.savedToFolder ? 'บันทึกแล้ว' : 'ดาวน์โหลดแล้ว'}:{' '}
              <span className="font-medium text-amber-300">{outcome.outputName}</span> — ย้าย {outcome.result.retier.moved}{' '}
              ไอเทม · 1 div = {formatNumber(rates.exaltedPerDivine, 1)} ex = {formatNumber(rates.chaosPerDivine, 1)} c ·{' '}
              <button className="link" onClick={() => download(outcome.outputName, outcome.result.bytes)}>
                ดาวน์โหลดอีกครั้ง
              </button>
              <br />
              <span className="text-zinc-400">ในเกม: Options → Game → Item Filter → เลือกไฟล์นี้ (ถ้าเลือกไว้แล้ว กด Reload)</span>
            </span>
          )}
        </div>
      </div>
      {outcome && hidden.length > 0 && (
        <div
          className={`mt-3 rounded border px-4 py-3 text-sm ${
            stillHidden.length === 0
              ? 'border-amber-500/40 bg-amber-500/10 text-amber-100'
              : 'border-red-500/50 bg-red-500/10 text-red-100'
          }`}
        >
          {stillHidden.length === 0
            ? `⚠ Filter ต้นแบบซ่อนของราคา ≥ ${warnLabel} อยู่ ${hidden.length} ชิ้น — ไฟล์ที่สร้างเปิดให้แสดงแล้ว`
            : `⚠ ของราคา ≥ ${warnLabel} ${stillHidden.length} ชิ้นจะถูกซ่อนในเกม`}{' '}
          (
          {hidden
            .slice(0, 3)
            .map((h) => `${h.price.source !== h.name ? h.price.source : h.name} ${formatPrice(outcome.result.prices.rates, h.price.divine)}`)
            .join(', ')}
          {hidden.length > 3 ? ', …' : ''}){' '}
          <button className="link" onClick={() => setTab('hidden')}>
            ดูรายการ
          </button>
        </div>
      )}
      {outcome && hidden.length === 0 && (
        <p className="mt-2 text-xs text-emerald-400">ตรวจแล้ว: ไม่มีของราคา ≥ {warnLabel} ที่ถูก Filter ซ่อน</p>
      )}
      {warnings.length > 0 && (
        <p className="mt-2 text-xs text-amber-300/80">poe.ninja บางหมวดโหลดไม่ได้: {warnings.join(' · ')}</p>
      )}

      {/* Tabs */}
      <div className="mt-6 flex gap-1 border-b border-zinc-800 text-sm">
        {(
          [
            ['results', 'ผลลัพธ์'],
            ['settings', 'เกณฑ์ราคา / ตัวเลือก'],
            ['hidden', `ของแพงที่ถูกซ่อน${hidden.length > 0 ? ` (${hidden.length})` : ''}`],
            ['unknown', 'ของใหม่ที่ Filter ไม่รู้จัก'],
            ['log', 'Log'],
          ] as [Tab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            className={`-mb-px border-b-2 px-4 py-2 ${
              tab === key ? 'border-amber-400 text-amber-300' : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mt-4">
        {tab === 'results' &&
          (outcome && rates ? (
            <ResultsTable
              changes={outcome.result.retier.changes}
              rates={rates}
              settings={settings}
              rescued={rescuedNames}
              onToggleLock={toggleLock}
            />
          ) : (
            <p className="text-sm text-zinc-400">กด "ดึงราคาและสร้าง Filter" แล้วผลจะแสดงที่นี่</p>
          ))}
        {tab === 'settings' && <ThresholdsPanel settings={settings} onChange={setSettings} />}
        {tab === 'hidden' &&
          (outcome && rates ? (
            <HiddenPanel hidden={hidden} rates={rates} warnLabel={warnLabel} />
          ) : (
            <p className="text-sm text-zinc-400">สร้าง Filter ก่อน แล้วผลการตรวจจะแสดงที่นี่</p>
          ))}
        {tab === 'unknown' &&
          (outcome && rates ? (
            <div>
              <p className="mb-3 text-sm text-zinc-400">
                ของที่มีราคาบน poe.ninja แต่ไม่มีชื่อใน Filter ต้นแบบ — เว็บไม่เติมชื่อใหม่ลง Filter (ชื่อที่เกมไม่รู้จักทำให้ทั้ง
                Filter โหลดไม่ขึ้น) ช่อง "ในเกม" บอกว่า Filter ต้นแบบจะแสดงหรือซ่อนของพวกนี้ ถ้าถูกซ่อน ให้อัปเดต Filter
                ต้นแบบจาก FilterBlade
              </p>
              <div className="max-h-[60vh] overflow-auto rounded border border-zinc-800">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-zinc-900 text-left text-zinc-400">
                    <tr>
                      <th className="px-3 py-2 font-medium">หมวด poe.ninja</th>
                      <th className="px-3 py-2 font-medium">ชื่อ / Base</th>
                      <th className="px-3 py-2 font-medium">ราคา</th>
                      <th className="px-3 py-2 font-medium">ในเกม</th>
                      <th className="px-3 py-2 font-medium">ราคามาจาก</th>
                    </tr>
                  </thead>
                  <tbody>
                    {outcome.result.retier.notInTemplate.map((item) => (
                      <tr key={`${item.category}|${item.key}`} className="border-t border-zinc-800/70">
                        <td className="px-3 py-1.5 text-zinc-400">{item.category}</td>
                        <td className="px-3 py-1.5">{item.key}</td>
                        <td className="px-3 py-1.5 tabular-nums">{formatPrice(rates, item.divine)}</td>
                        <td className="px-3 py-1.5 whitespace-nowrap">
                          {unknownHidden.has(item.key) ? (
                            <span className="text-red-400">⚠ ถูกซ่อน</span>
                          ) : item.divine >= warnDivine ? (
                            <span className="text-zinc-300">แสดง</span>
                          ) : (
                            <span className="text-zinc-500" title="ถูกกว่าเกณฑ์แจ้งเตือน จึงไม่ได้ตรวจ">—</span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 text-zinc-400">{item.source === item.key ? '' : item.source}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <p className="text-sm text-zinc-400">สร้าง Filter ก่อน แล้วรายการจะแสดงที่นี่</p>
          ))}
        {tab === 'log' && (
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <button
                className="btn"
                onClick={() => {
                  log('download log')
                  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')
                  download(`HWFilterAuto-web-log-${stamp}.txt`, new TextEncoder().encode(logReport(settings)))
                }}
              >
                ดาวน์โหลด Log
              </button>
              <span className="text-xs text-zinc-500">
                เก็บไว้ใน browser นี้เท่านั้น ไม่ถูกส่งไปไหน — ถ้าเจอปัญหา ดาวน์โหลดแล้วส่งไฟล์นี้มาที่ GitHub Issues ได้
              </span>
            </div>
            <pre className="max-h-[60vh] overflow-auto rounded border border-zinc-800 bg-zinc-950 p-3 text-xs whitespace-pre-wrap text-zinc-300">
              {logLines.length ? logLines.join('\n') : 'ยังไม่มี log'}
            </pre>
          </div>
        )}
      </div>

      <footer className="mt-10 border-t border-zinc-800 pt-4 text-xs text-zinc-500">
        ราคาจาก{' '}
        <a className="link" href="https://poe.ninja/poe2/economy" target="_blank" rel="noreferrer">
          poe.ninja
        </a>{' '}
        · โครงสร้าง tier ตาม NeverSink's filter / FilterBlade · ไม่เกี่ยวข้องกับ Grinding Gear Games ·{' '}
        <a className="link" href={`${REPO}/blob/main/LICENSE`} target="_blank" rel="noreferrer">
          MIT License
        </a>
      </footer>
    </div>
  )
}

/** Asks before overwriting a filter this site did not write, or the template itself. */
async function confirmOverwrite(folder: FileSystemDirectoryHandle, name: string, templateName: string): Promise<boolean> {
  const firstLine = await readFirstLine(folder, name)
  if (firstLine === null) return true
  const same = name.toLowerCase() === templateName.toLowerCase()
  if (firstLine.trim() === HEADER_START && !same) return true
  return window.confirm(
    same
      ? `ไฟล์ที่จะสร้างคือไฟล์ต้นแบบเอง (${name})\nจะเขียนทับและสำรองของเดิมเป็น .bak — ทำต่อไหม?`
      : `มีไฟล์ ${name} อยู่แล้ว และไม่ได้สร้างจากโปรแกรมนี้\nเขียนทับไหม?`,
  )
}
