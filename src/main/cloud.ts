import { constants, promises as fs } from 'fs'
import path from 'path'

// Finds cloud-synced folders already on this Mac, so the data folder can live in one of them.
// No electron imports: this module is unit-tested with plain temp-dir fixtures.

export type CloudId = 'icloud' | 'gdrive' | 'dropbox'

export interface CloudFolder {
  id: CloudId
  /** "iCloud Drive", "Google Drive (name@example.com)", "Dropbox (Business)"… */
  label: string
  /** Where the provider lives on disk; not necessarily writable (see resolveTarget). */
  root: string
}

/**
 * Google Drive mounts are read-only at the top; files go in the "My Drive" child, whose name
 * follows the system language.
 */
const MY_DRIVE_NAMES = ['My Drive', 'Il mio Drive', 'Mon Drive', 'Meine Ablage', 'Mi unidad', 'Meu Drive', 'Mijn Drive']

const isDir = (p: string) => fs.stat(p).then((s) => s.isDirectory(), () => false)

const isWritableDir = async (p: string) =>
  (await isDir(p)) && (await fs.access(p, constants.W_OK).then(() => true, () => false))

/**
 * Stage 1: which providers are installed. Looks only at names and at Dropbox's own info file,
 * never inside a provider's folder, so nothing here can raise a macOS permission prompt.
 */
export async function detectCloudFolders(home: string): Promise<CloudFolder[]> {
  const out: CloudFolder[] = []
  const storage = path.join(home, 'Library', 'CloudStorage')
  const mounts = (await fs.readdir(storage).catch(() => [] as string[])).sort()

  const icloud = path.join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs')
  if (await isDir(icloud)) out.push({ id: 'icloud', label: 'iCloud Drive', root: icloud })

  out.push(...(await labelled('gdrive', 'Google Drive', await googleDrives(home, storage, mounts))))
  out.push(...(await labelled('dropbox', 'Dropbox', await dropboxes(home, storage, mounts))))
  return out
}

interface Candidate {
  root: string
  /** Tells accounts apart when a provider has more than one. */
  tag: string
}

async function googleDrives(home: string, storage: string, mounts: string[]): Promise<Candidate[]> {
  const found: Candidate[] = mounts
    .filter((n) => n.startsWith('GoogleDrive-'))
    .map((n) => ({ root: path.join(storage, n), tag: n.slice('GoogleDrive-'.length) }))
  // older installs
  found.push({ root: path.join(home, 'Google Drive'), tag: '' })
  return found
}

async function dropboxes(home: string, storage: string, mounts: string[]): Promise<Candidate[]> {
  const found: Candidate[] = []
  try {
    const info = JSON.parse(await fs.readFile(path.join(home, '.dropbox', 'info.json'), 'utf8'))
    for (const [key, tag] of [['personal', 'Personal'], ['business', 'Business']] as const) {
      if (typeof info?.[key]?.path === 'string' && info[key].path) found.push({ root: info[key].path, tag })
    }
  } catch {}
  for (const n of mounts) {
    if (n === 'Dropbox' || n.startsWith('Dropbox-')) found.push({ root: path.join(storage, n), tag: n.slice('Dropbox-'.length) })
  }
  found.push({ root: path.join(home, 'Dropbox'), tag: '' })
  return found
}

/** Drops missing folders and duplicates (~/Dropbox is often a link into CloudStorage), then names what is left. */
async function labelled(id: CloudId, name: string, candidates: Candidate[]): Promise<CloudFolder[]> {
  const seen = new Set<string>()
  const kept: Candidate[] = []
  for (const c of candidates) {
    if (!(await isDir(c.root))) continue
    const real = await fs.realpath(c.root).catch(() => c.root)
    if (seen.has(real)) continue
    seen.add(real)
    kept.push(c)
  }
  return kept.map((c) => ({ id, root: c.root, label: kept.length > 1 && c.tag ? `${name} (${c.tag})` : name }))
}

/**
 * Stage 2, after the user picked a provider: the folder inside it where "justatxt" can be created,
 * or null when it cannot be worked out (the caller then lets the user point at it).
 */
export async function resolveTarget(folder: CloudFolder): Promise<string | null> {
  if (folder.id !== 'gdrive') return (await isWritableDir(folder.root)) ? folder.root : null

  for (const n of MY_DRIVE_NAMES) {
    const p = path.join(folder.root, n)
    if (await isWritableDir(p)) return p
  }
  // Unknown language: a mount with a single writable folder can only mean that one.
  if (!path.basename(folder.root).startsWith('GoogleDrive-')) return null
  const names = (await fs.readdir(folder.root).catch(() => [] as string[])).filter((n) => !n.startsWith('.'))
  const writable: string[] = []
  for (const n of names) {
    const p = path.join(folder.root, n)
    if (await isWritableDir(p)) writable.push(p)
  }
  return writable.length === 1 ? writable[0] : null
}
