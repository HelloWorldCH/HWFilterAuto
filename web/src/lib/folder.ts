// The game's filter folder through the File System Access API (Chrome, Edge, Opera).
// The folder handle is kept in IndexedDB so the next visit needs one click to allow it again.

export const folderSupported = typeof window !== 'undefined' && 'showDirectoryPicker' in window

export interface FolderFile {
  name: string
  lastModified: number
  handle: FileSystemFileHandle
}

const DB = 'hwfilterauto'
const STORE = 'handles'
const FOLDER_KEY = 'folder'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = run(db.transaction(STORE, mode).objectStore(STORE))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

export async function loadSavedFolder(): Promise<FileSystemDirectoryHandle | null> {
  if (!folderSupported) return null
  try {
    return ((await withStore('readonly', (s) => s.get(FOLDER_KEY))) as FileSystemDirectoryHandle | undefined) ?? null
  } catch {
    return null
  }
}

export async function pickFolder(): Promise<FileSystemDirectoryHandle> {
  const folder = await window.showDirectoryPicker({ id: 'hwfilterauto', mode: 'readwrite', startIn: 'documents' })
  await withStore('readwrite', (s) => s.put(folder, FOLDER_KEY)).catch(() => undefined)
  return folder
}

export async function hasPermission(folder: FileSystemDirectoryHandle): Promise<boolean> {
  return (await folder.queryPermission({ mode: 'readwrite' })) === 'granted'
}

/** Must run from a click: the browser asks the player again. */
export async function requestPermission(folder: FileSystemDirectoryHandle): Promise<boolean> {
  return (await folder.requestPermission({ mode: 'readwrite' })) === 'granted'
}

/** The .filter files in the folder, newest first. */
export async function listFilters(folder: FileSystemDirectoryHandle): Promise<FolderFile[]> {
  const files: FolderFile[] = []
  for await (const handle of folder.values()) {
    if (handle.kind !== 'file' || !handle.name.toLowerCase().endsWith('.filter')) continue
    const file = await handle.getFile()
    files.push({ name: handle.name, lastModified: file.lastModified, handle })
  }
  return files.sort((a, b) => b.lastModified - a.lastModified)
}

export async function readFirstLine(folder: FileSystemDirectoryHandle, name: string): Promise<string | null> {
  try {
    const file = await (await folder.getFileHandle(name)).getFile()
    const head = await file.slice(0, 200).text()
    return head.split(/\r?\n/)[0]
  } catch {
    return null
  }
}

export async function writeFile(folder: FileSystemDirectoryHandle, name: string, data: Uint8Array): Promise<void> {
  const handle = await folder.getFileHandle(name, { create: true })
  const writable = await handle.createWritable()
  await writable.write(data as Uint8Array<ArrayBuffer>)
  await writable.close()
}

export async function readFile(handle: FileSystemFileHandle): Promise<Uint8Array> {
  return new Uint8Array(await (await handle.getFile()).arrayBuffer())
}

/** Saves through the browser's downloads (Firefox, Safari, or no folder chosen). */
export function download(name: string, data: Uint8Array): void {
  const url = URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
