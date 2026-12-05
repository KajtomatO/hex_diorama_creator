# Hex Diorama Creator

A browser app for designing hex-based, BattleTech-inspired terrain dioramas: display models, not game scale. You start with a flat plate of hexes, raise and lower them, paint their tops and walls, and export a watertight STL or a multi-color 3MF for PrusaSlicer.

It replaces the Python desktop app of versions 1.x, which `DESIGN.md` describes; `docs/PLAN.md` records where the web version decides differently. Project files are the same `.hexdio` format, so files from the desktop app open unchanged.

Everything runs in your browser. The server only hands out the app's files; your projects never leave your computer.

## Open it

- **On the web:** https://kajtomato.github.io/hex_diorama_creator/ is the newest release. https://kajtomato.github.io/hex_diorama_creator/beta/ is the newest work, marked BETA in the header. `docs/RELEASING.md` says how both are published.
- **On the local network:** browse to `http://192.168.0.153:5273` (or the address of the computer that serves it). `docs/DEPLOY.md` says how to run that server.

The header shows the version after the name, such as `v2.0.0`. The beta shows `v2.1.0-beta+a1b2c3d` and the LAN server `v2.0.0-local+a1b2c3d`: the version, where it was built and its commit. Hover over it to read the date of its code; a bug report should name the commit.

It works in current desktop Chromium and Firefox with WebGL2.

## The app

The 3D view fills the window, with the navigation card (Top, Iso, Front, 90° steps, Fit) over it and the status strip under it: the hex under the pointer and its level, the model's maximum height, the hex count and whether there are unsaved changes. The header holds the File menu, New / Open / Save, Undo / Redo and the light and dark theme. The sidebar on the right has three sections:

1. **Tools.** Raise/Lower, Paint and Select, and the Paint walls switch, which makes Paint color the hexes' walls instead of their tops.
2. **Colors.** The palette. The top color (★) is the default color of every hex. Click a color to paint with it. Add, Edit…, Rename…, Remove, move up and down, and Groove → selected, which makes it the color of the grooves between hexes. Colors imported from a 3MF are tagged 3MF.
3. **Project.** The name, the five sizes in mm (hex width, hex height per level, plate minimum thickness, groove width and depth), the grid size (fixed when the project is made), and the groove color: on or off, and how far down the walls it reaches.

**Export**, at the sidebar's foot, has Export STL, Export 3MF (color) and Import colors, and shows the last export's summary.

With the Select tool a card over the view acts on the selected hexes: Raise, Lower, Set Level…, Paint and Clear, each one undo step.

## Controls

| Mouse over the view | Action |
|---|---|
| Left click or drag | the tool: raise, paint, or select |
| Right click or drag, or Alt + left | the tool's other action: lower, clear paint, or deselect |
| Shift + drag | orbit |
| Ctrl + drag, or middle drag | pan |
| Ctrl + Shift + drag | spin about the view axis |
| Wheel | zoom to the pointer |

A drag edits each hex it crosses once, and the whole drag is one undo step. With the Select tool a drag draws a box.

| Key | Action |
|---|---|
| 1, 2, 3 | Raise/Lower, Paint, Select |
| W | Paint walls on or off |
| Esc | clear the selection |
| Ctrl+Z, Ctrl+Y or Ctrl+Shift+Z | undo, redo |
| Ctrl+O, Ctrl+S, Ctrl+Shift+S | open, save, save as |

On a Mac, Cmd stands for Ctrl. Inside a text field Ctrl+Z undoes your typing, and the other keys type.

## Files

- **`.hexdio` project:** JSON, format version 2, the same as the desktop app's. Open reads version 1 files too, and says what it migrated or repaired. Drop a file anywhere on the window to open it. Save downloads `<name>.hexdio`, as a browser cannot write over the file you opened.
- **STL export:** one watertight solid of the whole plate, binary STL, built in a background worker and checked before it is written. Your slicer can use it as it is.
- **3MF export (color):** a PrusaSlicer project with one part per color, each on an extruder. After you import colors from a PrusaSlicer 3MF, the export reuses that file's printer and filament settings and puts each imported color on its own extruder slot; the summary lists which color prints on which extruder.
- **Import colors:** reads the filament colors of a PrusaSlicer 3MF into the palette as one undo step. `files-for-tests/` holds two such files.

The browser keeps a copy of your work: it is saved about a second after each change and restored when you open the app again, and File → Open Recent holds the last 8 projects you opened or saved. That copy stays in this browser only, so save the project to keep it.

## Development

You need Node 24 or newer. From the repository root:

```sh
scripts/install.sh       # packages, and the browsers for the tests
npm run dev              # development server with hot reload
scripts/ci.sh            # type check, unit tests, browser smoke tests
scripts/ci.sh --full     # every test
scripts/serve.sh         # build and serve on port 5273
```

- `src/core/`: the model, geometry, file formats and editing commands, in plain TypeScript with no DOM or three.js. `src/workers/`: the STL export (manifold-3d). `src/app/`: the session state the UI renders (`src/app/README.md`). `src/view/`: the three.js viewport. `src/ui/`: the Preact components.
- Unit tests are in `test/unit/` (Vitest), with golden data made by the former Python app in `test/fixtures/`. Browser tests are in `e2e/` (Playwright, Chromium with SwiftShader, and Firefox when installed); tests tagged `@smoke` make the quick suite. `e2e/TESTIDS.md` lists the hooks they use.
- `.github/workflows/ci.yml` runs the quick suite on GitHub for every push to master or beta and every pull request.

The docs:

- `docs/DEPLOY.md`: running the LAN server, updating it, and running the tests.
- `docs/RELEASING.md`: the release and beta sites on GitHub Pages, and how a release is made.
- `DESIGN.md`: the specification, written from the Python desktop app (1.x).
- `goal.md`: the original brief. `reference/`: a photo of a printed plate.
- `docs/PLAN.md`: the stack, the layout of the code, and the decisions where the web version differs from `DESIGN.md`.
