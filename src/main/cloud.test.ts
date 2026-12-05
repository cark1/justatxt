import { promises as fs } from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { detectCloudFolders, resolveTarget, type CloudFolder } from './cloud'

let home: string

const mk = (...parts: string[]) => fs.mkdir(path.join(home, ...parts), { recursive: true })
const at = (...parts: string[]) => path.join(home, ...parts)
const ICLOUD = ['Library', 'Mobile Documents', 'com~apple~CloudDocs']
const STORAGE = ['Library', 'CloudStorage']

beforeEach(async () => {
  home = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'justatxt-cloud-')))
})

afterEach(async () => {
  await fs.rm(home, { recursive: true, force: true })
})

describe('detectCloudFolders', () => {
  it('finds nothing on a Mac with no cloud folders', async () => {
    expect(await detectCloudFolders(home)).toEqual([])
  })

  it('finds iCloud Drive', async () => {
    await mk(...ICLOUD)
    expect(await detectCloudFolders(home)).toEqual([{ id: 'icloud', label: 'iCloud Drive', root: at(...ICLOUD) }])
  })

  it('finds a Google Drive account without naming it', async () => {
    await mk(...STORAGE, 'GoogleDrive-me@example.com', 'My Drive')
    expect(await detectCloudFolders(home)).toEqual([
      { id: 'gdrive', label: 'Google Drive', root: at(...STORAGE, 'GoogleDrive-me@example.com') }
    ])
  })

  it('names each Google Drive account when there are several', async () => {
    await mk(...STORAGE, 'GoogleDrive-me@example.com')
    await mk(...STORAGE, 'GoogleDrive-work@example.com')
    expect((await detectCloudFolders(home)).map((c) => c.label)).toEqual([
      'Google Drive (me@example.com)',
      'Google Drive (work@example.com)'
    ])
  })

  it('reads personal and business Dropbox folders from info.json', async () => {
    await mk('Personal Box')
    await mk('Work Box')
    await mk('.dropbox')
    await fs.writeFile(
      at('.dropbox', 'info.json'),
      JSON.stringify({ personal: { path: at('Personal Box') }, business: { path: at('Work Box') } })
    )
    expect(await detectCloudFolders(home)).toEqual([
      { id: 'dropbox', label: 'Dropbox (Personal)', root: at('Personal Box') },
      { id: 'dropbox', label: 'Dropbox (Business)', root: at('Work Box') }
    ])
  })

  it('ignores an info.json that points at a missing folder', async () => {
    await mk('.dropbox')
    await fs.writeFile(at('.dropbox', 'info.json'), JSON.stringify({ personal: { path: at('gone') } }))
    expect(await detectCloudFolders(home)).toEqual([])
  })

  it('finds Dropbox in CloudStorage and does not list the ~/Dropbox link twice', async () => {
    await mk(...STORAGE, 'Dropbox')
    await fs.symlink(at(...STORAGE, 'Dropbox'), at('Dropbox'))
    expect(await detectCloudFolders(home)).toEqual([{ id: 'dropbox', label: 'Dropbox', root: at(...STORAGE, 'Dropbox') }])
  })

  it('lists providers in a stable order', async () => {
    await mk('Dropbox')
    await mk(...STORAGE, 'GoogleDrive-me@example.com')
    await mk(...ICLOUD)
    expect((await detectCloudFolders(home)).map((c) => c.id)).toEqual(['icloud', 'gdrive', 'dropbox'])
  })
})

describe('resolveTarget', () => {
  const drive = (): CloudFolder => ({ id: 'gdrive', label: 'Google Drive', root: at(...STORAGE, 'GoogleDrive-me@example.com') })

  it('uses the iCloud or Dropbox folder itself', async () => {
    await mk(...ICLOUD)
    expect(await resolveTarget({ id: 'icloud', label: 'iCloud Drive', root: at(...ICLOUD) })).toBe(at(...ICLOUD))
  })

  it('gives up on a folder that cannot be written to', async () => {
    await mk('Dropbox')
    await fs.chmod(at('Dropbox'), 0o555)
    expect(await resolveTarget({ id: 'dropbox', label: 'Dropbox', root: at('Dropbox') })).toBeNull()
    await fs.chmod(at('Dropbox'), 0o755)
  })

  it('uses "My Drive" inside a Google Drive mount', async () => {
    await fs.mkdir(path.join(drive().root, 'My Drive'), { recursive: true })
    await fs.mkdir(path.join(drive().root, 'Shared drives'))
    expect(await resolveTarget(drive())).toBe(path.join(drive().root, 'My Drive'))
  })

  it('knows the Italian name of "My Drive"', async () => {
    await fs.mkdir(path.join(drive().root, 'Il mio Drive'), { recursive: true })
    await fs.mkdir(path.join(drive().root, 'Drive condivisi'))
    expect(await resolveTarget(drive())).toBe(path.join(drive().root, 'Il mio Drive'))
  })

  it('uses the only writable folder when the name is unknown', async () => {
    await fs.mkdir(path.join(drive().root, 'Min enhet'), { recursive: true })
    await fs.mkdir(path.join(drive().root, '.shortcut-targets-by-id'))
    expect(await resolveTarget(drive())).toBe(path.join(drive().root, 'Min enhet'))
  })

  it('gives up when several unknown folders could be the one', async () => {
    await fs.mkdir(path.join(drive().root, 'Min enhet'), { recursive: true })
    await fs.mkdir(path.join(drive().root, 'Delade enheter'))
    expect(await resolveTarget(drive())).toBeNull()
  })

  it('does not guess inside an old-style ~/Google Drive folder', async () => {
    await mk('Google Drive', 'Photos')
    expect(await resolveTarget({ id: 'gdrive', label: 'Google Drive', root: at('Google Drive') })).toBeNull()
  })
})
