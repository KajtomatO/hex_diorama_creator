# Releasing

This is for the owner of the repository. The web app is published on GitHub Pages at two addresses:

- **https://kajtomato.github.io/hex_diorama_creator/** shows the newest release. Most people should only ever see this one.
- **https://kajtomato.github.io/hex_diorama_creator/beta/** shows the newest work, for trying it before it is released.

Both are built and published by `.github/workflows/pages.yml`, which runs `web/scripts/build-pages.sh`. GitHub serves the files, and the app runs in each visitor's browser as it does on the LAN server. The tests run separately, in `.github/workflows/web-ci.yml`, on every push to `master` or `beta` and every pull request. The Python app's own workflow, `ci.yml`, is unchanged.

## The two branches

- **`master` holds releases.** Each release is tagged `vX.Y.Z` on `master`, such as `v2.0.0`.
- **`beta` is where the work goes.** Every push to `beta` publishes it at `/beta/` within a few minutes.

The release address shows the newest tag `vX.Y.Z` that is on `master`, the highest version number. A tag on any other branch is never published there, and neither is a commit on `master` without a tag.

## The version number

The version is written in one place, `"version"` in `web/package.json`, and `web/package-lock.json` repeats it. One command, run in `web/`, sets both without committing or tagging anything:

```sh
npm version 2.1.0 --no-git-tag-version
```

The page shows the version in its header, after the name. A release shows just its number, such as `v2.0.0`. Every other build adds where it comes from and its commit: the beta site shows an amber BETA label and `v2.1.0-beta+a1b2c3d`, and the LAN server and the tests show `v2.0.0-local+a1b2c3d` (with `-dirty` when the checkout had uncommitted changes). Hover over the version for the kind of build, the date of its code and its commit.

The web app starts at 2.0.0, after the Python app's 1.x. A project file says what it holds by its own format number, which the version does not change.

## How to release

After each release, `beta` already carries the next version (step 5), so its site shows `2.1.0-beta+...`.

1. On `beta`, check that `web/package.json` says the version you are releasing. To release another number, set it and commit:

   ```sh
   git checkout beta
   (cd web && npm version 2.1.0 --no-git-tag-version)
   git commit -am "Version 2.1.0"
   ```

2. Run `web/scripts/ci.sh --full` on the server and let it finish. It must end with "CI passed."
3. Merge `beta` into `master`:

   ```sh
   git checkout master
   git merge --ff-only beta
   ```

   If git answers "Not possible to fast-forward", `master` has a commit that `beta` lacks, such as a quick fix: merge `master` into `beta` first (below), run step 2 again, then this step.

4. Tag the release on `master` with the version `web/package.json` says, and push both in one command:

   ```sh
   git tag v2.1.0
   git push origin master v2.1.0
   ```

   The tag push starts the Pages workflow, which publishes `v2.1.0` at the release address. If the tag is not the version `web/package.json` says at that commit, the build stops with a message and nothing is published. If the tag is not of the form `vX.Y.Z`, not on `master`, or lower than a release already on `master`, the run turns red with the reason and the address keeps the release it had.

5. Go back to `beta`, set the next version, and push:

   ```sh
   git checkout beta
   (cd web && npm version 2.2.0 --no-git-tag-version)
   git commit -am "Start 2.2.0"
   git push origin beta
   ```

## Merging master back into beta

After a quick fix on `master`, `beta` needs it too:

```sh
git checkout beta
git merge master
```

The version always conflicts, as `beta` has the next version and `master` the fix's. Keep `beta`'s:

```sh
git checkout --ours web/package.json web/package-lock.json
git add web/package.json web/package-lock.json
git status
```

If `git status` lists any other file as unmerged, settle it by hand and `git add` it. Then `git commit --no-edit` and `git push origin beta`. If the fix also added or updated a package, make that change on `beta` again, as `--ours` kept `beta`'s whole `package.json`.

## A quick fix on master

When a release needs a fix that cannot wait, for example 2.1.1 for 2.1.0:

```sh
git checkout master
# make the fix and commit it, then:
(cd web && npm version 2.1.1 --no-git-tag-version)
git commit -am "Version 2.1.1"
web/scripts/ci.sh --full
git tag v2.1.1
git push origin master v2.1.1
```

Then merge `master` back into `beta`, as above.

## Taking a bad release down

Tag a fixed version: the release address always shows the newest tag on `master`, so pushing `v2.1.1` replaces `v2.1.0` within minutes. If the fix takes time, release the last good code again under a new number:

```sh
git checkout master
git restore --source=v2.0.0 --staged --worktree -- web
(cd web && npm version 2.1.1 --no-git-tag-version)
git commit -am "Version 2.1.1: the web app of v2.0.0 again"
web/scripts/install.sh
web/scripts/ci.sh --full
git tag v2.1.1
git push origin master v2.1.1
```

Then record on `beta` that it has seen this commit, keeping its own code: `git checkout beta && git merge -s ours --no-edit master && git push origin beta`. Do not use `-s ours` after a quick fix: it would leave the fix out of `beta`.

Deleting a tag alone publishes nothing, as no workflow runs for a deleted tag. Run the workflow by hand afterwards (Actions, Pages, Run workflow).

## When a build fails

- **The release does not build:** nothing is published, the run is red, and both addresses keep what they had. Fix it on `master` as a quick fix.
- **Only the beta does not build:** the release is still published, and `/beta/` shows a page saying the beta is not available, with a link to the release. The run's page shows the error. Fix `beta` and push again.

## One-time setup on GitHub

The repository is `KajtomatO/hex_diorama_creator`, with `master` as its default branch.

1. **Settings, Pages, Build and deployment, Source: GitHub Actions.**
2. **Settings, Environments, `github-pages`** (create it if it is not listed), **Deployment branches and tags:** choose "Selected branches and tags", and add the branch `beta` and the tag pattern `v*`. Without them GitHub refuses to deploy a release tag or a push to `beta`.
3. Push the workflows on `master`, then create `beta` and the first release tag, and push them:

   ```sh
   git branch beta
   git tag v2.0.0
   git push origin master beta v2.0.0
   ```

   The tag and the branch each start a Pages run, and each run publishes both addresses.

4. Start the next version on `beta`, so its site no longer shows `2.0.0-beta+...`, which would read as older than the release:

   ```sh
   git checkout beta
   (cd web && npm version 2.1.0 --no-git-tag-version)
   git commit -am "Start 2.1.0"
   git push origin beta
   ```

5. Open both addresses: the release shows `v2.0.0` and no BETA label, `/beta/` shows BETA and `v2.1.0-beta+...`. On each, raise a hex and export an STL and a 3MF.

## What visitors see

- At the release address: the app as released, with its version in the header. Search engines may list it.
- At `/beta/`: the newest work, marked BETA, with the version and commit. Its page asks search engines not to list it (`noindex`).
- Both are served over HTTPS, so browsers save the exported files without the warning Chrome may give on the plain-http LAN server.
- Both addresses share the browser's storage, as they are the same site to the browser: the theme, the autosave and Open Recent are shared between them.
- A push to `beta` publishes the release again too, built from the same commit with the same date, so its files keep their names and an open page goes on working. A page open on `/beta/` while a new beta is published may fail to start its next STL export: reload it.

## Building the site yourself

`web/scripts/build-pages.sh <release-ref> <beta-ref or -> <out-dir>` builds what the workflow builds, from any two commits, into a new or empty folder outside the repository:

```sh
web/scripts/build-pages.sh v2.0.0 beta /tmp/site
```

It checks each commit out in a temporary git worktree outside the repository, removed afterwards, and builds its `web/`, so the working tree, `dist/` and `dist-ci/` are left alone. It uses this checkout's `web/node_modules` when a commit's `package-lock.json` pins the same packages, and otherwise runs `npm ci` for it. To look at the result, serve the folder at `/hex_diorama_creator/` on a spare port; `e2e/pages.spec.ts` does exactly that.
