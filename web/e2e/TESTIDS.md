# `data-testid` attributes of the UI

Stable hooks for Playwright (`page.getByTestId(...)`). Everything else (classes, layout) may change. The
app's state is read through `window.__hdc` under `?test=1` (src/app/testHooks.ts); click hexes at
`__hdc.hexScreenPoint(col, row)`.

## Header (src/ui/Header.tsx)

| id | what |
|---|---|
| `app-version` | version text; its `title` is the build tooltip (`buildTitle`) |
| `beta-chip` | BETA label, beta builds only |
| `header-project` | project chip (name, modified mark, file name) |
| `header-project-name` | the project name |
| `header-modified` | the `*` while there are unsaved changes |
| `file-menu` | File ▾ button; its list is `file-menu-list` |
| `menu-new`, `menu-open`, `menu-recent`, `menu-save`, `menu-save-as`, `menu-export-stl`, `menu-export-3mf`, `menu-import`, `menu-about` | File menu items (`role="menuitem"`) |
| `menu-recent-list` | the Open Recent submenu; its items are `recent-0` … `recent-7` and `recent-clear` |
| `new`, `open`, `save` | New Project…, Open…, Save icon buttons |
| `undo`, `redo` | history buttons; `title` names the step (`Undo Raise (Ctrl+Z)`) |
| `theme` | dark / light toggle |

## Sidebar (src/ui/Sidebar/*, src/ui/ExportBox.tsx)

| id | what |
|---|---|
| `sidebar` | the `<aside>`; `sidebar-toggle` hides / shows it |
| `sections` | the scrolling sections |
| `section-tools-toggle`, `section-colors-toggle`, `section-project-toggle` | fold a section (the §8.1 panel toggles, `aria-expanded`) |
| `tool-raise`, `tool-paint`, `tool-select` | tool buttons (`aria-pressed`) |
| `paint-walls` | Paint walls checkbox |
| `active-paint` | the active color and target |
| `palette` | the color list (`role="listbox"`) |
| `palette-row-<position>` | one row, by position (`aria-selected`, `data-color-id`) |
| `color-add`, `color-edit`, `color-rename`, `color-remove`, `color-up`, `color-down`, `groove-to-selected` | palette buttons |
| `color-add-input`, `color-edit-input` | the hidden `<input type="color">` behind Add / Edit…: `fill('#rrggbb')` adds or edits |
| `project-name` | project name field (Enter / blur commits) |
| `param-hex_width_mm`, `param-hex_height_mm`, `param-plate_min_thickness_mm`, `param-groove_width_mm`, `param-groove_depth_mm` | parameter fields; ArrowUp / ArrowDown step; the red message is `param-<name>-error` |
| `scale-note` | `{W} mm = {P}% BattleTech scale` |
| `grid-size` | `cols × rows (fixed)` |
| `groove-color-enabled` | groove color checkbox |
| `groove-color-depth` | spill depth field (`groove-color-depth-error`) |
| `export-box` | the pinned Export block |
| `export-stl`, `export-3mf`, `import-colors` | export / import buttons |
| `template-status` | `Template: <file>` while a 3MF template is held |
| `export-busy` | shown while an export runs |
| `export-summary` | the last export's summary or failure |

## Viewport (src/ui/Viewport.tsx, NavPanel.tsx, SelectionPanel.tsx, Toasts.tsx)

| id | what |
|---|---|
| `viewport` | the host of the canvas |
| `nav-panel` | navigation card |
| `view-top`, `view-iso`, `view-front`, `zoom-fit` | presets and Fit |
| `rotate-left`, `rotate-right`, `tilt-up`, `tilt-down` | the 90° steps |
| `mouse-legend-toggle`, `mouse-legend` | the mouse legend and its fold |
| `selection-panel` | only with the Select tool |
| `selection-count` | `none` / `N hexes` |
| `sel-raise`, `sel-lower`, `sel-set-level`, `sel-paint`, `sel-clear` | group operations |
| `toast`, `toast-close` | info messages |
| `renderer-card` | "Drawing in software" warning |
| `drop-hint` | shown while files are dragged over the window |
| `no-gl` | "3D view unavailable" with the reason |

## Status strip (src/ui/StatusStrip.tsx)

`status`, `status-hover` (`Hover: (c, r) · level N` / `Hover: —`), `status-note` (shown instead of the hover text
while a note such as `Saved castle.hexdio` is set), `status-max-height`, `status-hexes`, `status-dirty`
(`Modified *` / `Saved`), `status-hint`.

## Dialogs (src/ui/dialogs/*)

All are native modal `<dialog>`s; Esc cancels.

| dialog id | controls |
|---|---|
| `new-project-dialog` | `new-name`, `new-cols`, `new-rows`, `new-<param name>` (each with `new-<field>-error`), `new-project-error`, `new-project-cancel`, `new-project-ok` |
| `set-level-dialog` | `set-level-input`, `set-level-error`, `set-level-ok` |
| `unsaved-dialog` | `unsaved-save`, `unsaved-discard`, `unsaved-cancel` |
| `save-as-dialog` | `save-as-input`, `save-as-ok` |
| `rename-color-dialog` | `rename-color-input`, `rename-color-ok` |
| `about-dialog` | `about-version`, `about-close` |
| `message-dialog` | warnings and errors (load repairs, failures); `message-ok` |
