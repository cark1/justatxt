# Just a txt

Friendly todo lists, saved as plain .txt files.

A minimal editor for macOS that lives in the menu bar. Each window is a `.txt` file in the `justatxt` folder, written in standard Markdown:

```
# Group
- [ ] to do
- [ ] read [article](https://example.com)
- [ ] item on several lines
  second line (⇧ Enter)
```

On first launch the app asks where to create the `justatxt` folder, offering iCloud Drive, Google Drive and Dropbox when they are installed, so your files sync across Macs. You can change it later from the menu bar.

## Commands

```bash
npm install
npm run dev      # the app in development (the renderer also opens at http://localhost:5173 with fake data)
npm test         # tests for the logic (parsing, moves, cloud folder detection)
npm run dist     # builds dist/Just-a-txt-mac-arm64.dmg and -x64.dmg, unsigned
npm run release  # signs, notarizes and uploads a draft release to GitHub
```

To try a first launch without touching your real settings, point the app at an empty folder:

```bash
JUSTATXT_USER_DATA=/tmp/justatxt-test npm run dev
```

## Shortcuts and interactions

| | |
|---|---|
| `#` at the start of a line | new group (the space after `#` is added for you) |
| `[] ` at the start of a line | new item |
| Enter on an item or a title | new item (on an empty item: an empty line); elsewhere it is a normal line break |
| ⇧ Enter | new line inside the same item (indented by 2 spaces) |
| `# ` on an empty item | turns it into a group |
| Backspace at the start of an item | removes the checkbox |
| ⌘↵ | checks the item (or turns the line into an item) |
| Check an item | it fades out and is removed from the file; ⌘Z brings it back |
| ⌘↑ / ⌘↓ (or ⌥↑ / ⌥↓) | moves the item; on a title, moves the whole group |
| Handle on the left (hover) | drag and drop items and groups |
| Select a word + ⌘V a URL | becomes a link: click to open it, hover to see or change the address |
| ⌘N | new file (`YYYY-MM-DD_HHmm.txt`) |
| Click the title | renames the file |

Closing a window saves it; a file that is empty when closed is deleted. The list of files, "Folder → Change folder…" (chooses where the `justatxt` folder is created, with the option to move the existing files there) and "Open at login" are in the menu bar icon.

## Structure

- `src/main` — the Electron process: files on disk, windows (with one pre-loaded window so files open instantly), tray, the watcher for external changes, cloud folder detection and the first-launch screen.
- `src/preload` — the IPC bridges.
- `src/renderer/src/editor` — CodeMirror 6: `model.ts` (pure logic, tested), `decorations.ts` (rendering), `commands.ts` (keyboard, paste), `dragdrop.ts`.
- `src/renderer/onboarding.html` — the first-launch screen and the "can't open the folder" screen.
- `site` — the demo website, published at justatxt.com.

## Releasing a new version

1. Bump `version` in `package.json` (e.g. `0.2.0`).
2. `npm run release` — signs with the Developer ID certificate, notarizes (the `justatxtnotarytool` profile of `notarytool`) and uploads the DMG, the zip and `latest-mac.yml` to a **draft release** on GitHub.
3. On GitHub, check the draft and publish it.

Installed apps check for updates at launch and every 6 hours, download them in the background and install them on quit (or right away from "Restart to update" in the menu). The website always downloads `releases/latest/download/Just-a-txt-mac-arm64.dmg` (Apple Silicon) or `Just-a-txt-mac-x64.dmg` (Intel): one app per chip, half the size of a universal one.
