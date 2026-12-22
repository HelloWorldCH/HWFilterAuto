// What the site remembers between visits, in localStorage.

import { normalizeSettings, type TierSettings } from '../core/tierSettings.ts'

const KEY = 'hwfilterauto:v1'

export interface Prefs {
  league?: string
  /** Name of the template last used from the folder. */
  templateName?: string
  outputName?: string
  settings: TierSettings
}

export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY)
    const saved = raw ? (JSON.parse(raw) as Partial<Prefs>) : {}
    return { ...saved, settings: normalizeSettings(saved.settings) }
  } catch {
    return { settings: normalizeSettings(null) }
  }
}

export function savePrefs(prefs: Prefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs))
  } catch {
    // Private mode or full storage: settings just won't be remembered.
  }
}
