# Running the server

This is for whoever runs the app on the local network. The app runs entirely in each visitor's browser: the server only hands out the built files. Nothing is uploaded to it, and it keeps no data.

The app is also published on GitHub Pages, at https://kajtomato.github.io/hex_diorama_creator/ (the newest release) and https://kajtomato.github.io/hex_diorama_creator/beta/ (the newest work). `docs/RELEASING.md` says how those are built; this file is about the LAN server. All commands below run in `web/`.

## What you need

- **On the server:** Linux, Node 24 or newer, and npm. The browsers for the tests come with `scripts/install.sh`.
- **On each computer that uses the app:** a current desktop Chromium or Firefox, with WebGL2 and module workers.

## Install

```sh
scripts/install.sh
```

It checks for Node 24, runs `npm ci` when the packages in `package-lock.json` differ from what is installed, and downloads Chromium and Firefox for the browser tests into `~/.cache`. Run like this it never needs root, and it is safe to run again. `npm ci` deletes `node_modules` and installs every package again, so it must not run while the tests or the server are running.

Firefox needs a display for its WebGL tests. To install the system libraries the browsers need, and `xvfb`, a virtual display, run it once as:

```sh
WITH_SYSTEM_DEPS=1 scripts/install.sh
```

That is the only part that uses `sudo` (through `apt-get`). Without it, where the system lacks Firefox's GTK libraries, the script unpacks them into `~/.cache/hex-diorama-creator` instead, and without `xvfb` the Firefox tests that need WebGL skip themselves.

## Serve

```sh
scripts/serve.sh
```

It builds the app into `dist/`, then serves `dist/` on port 5273 on every network address of the server. Browse to `http://192.168.0.153:5273` (or the server's own address). It refuses to start if port 5273 is taken, rather than pick another port. Leave it running in a terminal, or start it in the background:

```sh
nohup scripts/serve.sh > serve.log 2>&1 &
```

If another computer cannot reach the page, check that the server's firewall lets port 5273 in.

## Update

After new commits arrive (`git pull`), with the tests stopped:

```sh
scripts/install.sh
```

Then stop the server (Ctrl+C in its terminal, or end its process) and run `scripts/serve.sh` again: it builds the new version before it serves it. Reload the page in the browser. The header shows which build you are looking at, such as `v2.0.0-local+a1b2c3d`: the version and the commit the server was built from, with `-dirty` if the checkout had uncommitted changes.

The server reads `dist/` from disk on every request, and only `scripts/serve.sh` builds into it. Nothing else should build into `dist/` while it runs: a page already open would lose files it still loads, such as the export worker.

## Serving the build from another web server

The build is a plain folder of static files, so any static web server can serve it. Build a copy into a folder of its own, so `dist/` and the server on 5273 are left alone:

```sh
npx vite build --outDir ../../hdc-static --emptyOutDir
```

- It can be served at the root of a host or in a subfolder: the page loads every file by a path relative to itself (`./assets/...`).
- Send `.js` files as `text/javascript`, since the browser starts the export's module worker only from a file sent as JavaScript, and `.wasm` files as `application/wasm`.
- No special headers are needed: the app uses no SharedArrayBuffer, so it needs no cross-origin isolation.

## Plain http is enough

On a network address, plain `http` is not a secure context, and browsers keep some features for secure contexts only. The app uses none of them: files are opened with a file input or a drop, and saved through a download link, without the File System Access API, service workers or the async clipboard. The browser tests run against the server's network address, not `localhost`, which a browser counts as secure and which would hide such a problem.

Chrome may count a file downloaded from a plain-http network address as an insecure download and ask whether to keep it. Choose Keep, use Firefox, or use the HTTPS site on GitHub Pages.

## Running the tests

```sh
scripts/ci.sh          # the quick suite: about 3 minutes
scripts/ci.sh --full   # every test: about 4 minutes
```

- **The quick suite** runs the type check, the unit tests in Node (Vitest), and the browser tests tagged `@smoke`: in Chromium on the development server and on the build, and in Firefox on the build. It must end with "CI passed."
- **`scripts/ci.sh --full`** runs every browser test as well, including the 50×50 tests and the GitHub Pages build, which `e2e/pages.spec.ts` makes with `scripts/build-pages.sh` from a snapshot of the working tree and serves under `/hex_diorama_creator/` on a spare port. Run it before each commit.
- **Firefox needs a display** for WebGL. When `DISPLAY` is not set and `xvfb` is installed, `scripts/ci.sh` runs the browser tests under `xvfb-run`. Set `HDC_NO_FIREFOX=1` to leave Firefox out.
- **The Python app** is used by one unit test, `test/unit/projectfile/python.test.ts`, which loads TypeScript-written files in it. It skips itself where the repository's `.venv` is missing.

The browser tests build the app into `dist-ci/` and serve it on port 5284, with the development server on port 5283, both on the network address `192.168.0.153`. Set `HDC_LAN_IP` if the server's address is another. On GitHub (where `CI` is set) they use `127.0.0.1`. They never touch `dist/` or port 5273, so they can run while the app is being served. A failed test leaves its trace in `test-results/`: `npx playwright show-trace <trace.zip>` replays it.

GitHub runs the quick suite in Chromium for every push to `master` or `beta` and every pull request (`.github/workflows/web-ci.yml`), and keeps the failed tests' traces as the run's `test-results` artifact.
