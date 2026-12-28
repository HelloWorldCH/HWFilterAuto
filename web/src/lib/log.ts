// The site's log: what happened in this browser, for bug reports. Kept in localStorage (the last
// 1000 lines, earlier visits included), never sent anywhere; "ดาวน์โหลด Log" saves it as a text file
// together with the settings and the browser's name.

import { WEB_VERSION } from '../core/generate.ts'

const KEY = 'hwfilterauto:log'
const MAX_LINES = 1000

let lines: string[] = readSaved()
const listeners = new Set<(lines: string[]) => void>()

function readSaved(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(saved) ? saved.filter((l) => typeof l === 'string') : []
  } catch {
    return []
  }
}

function stamp(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export function log(text: string): void {
  lines = [...lines, `[${stamp()}] ${text}`].slice(-MAX_LINES)
  try {
    localStorage.setItem(KEY, JSON.stringify(lines))
  } catch {
    // Storage full or blocked: the log still lives in memory for this visit.
  }
  for (const listener of listeners) listener(lines)
}

export function logError(what: string, error: unknown): void {
  log(`ERROR ${what}: ${error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error)}`)
}

export function getLog(): string[] {
  return lines
}

export function subscribeLog(listener: (lines: string[]) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Errors nothing else caught still reach the log. */
export function installErrorHandlers(): void {
  window.addEventListener('error', (e) => logError('page', e.error ?? e.message))
  window.addEventListener('unhandledrejection', (e) => logError('promise', e.reason))
}

/** The text file a player sends with a bug report. */
export function logReport(settings: unknown): string {
  return [
    `HWFilterAuto web ${WEB_VERSION}`,
    `Saved    : ${stamp()}`,
    `Browser  : ${navigator.userAgent}`,
    `Language : ${navigator.language}`,
    '',
    '== Settings ==',
    JSON.stringify(settings, null, 2),
    '',
    '== Log ==',
    ...lines,
    '',
  ].join('\n')
}
