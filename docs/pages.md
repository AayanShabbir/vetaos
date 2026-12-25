# The public site on GitHub Pages

VetaOS can be shown as a plain website at `https://<owner>.github.io/vetaos/`. It is the same web app with sample data. It has no server, reads no machine and sends nothing to the Engine. The desktop app and the dev server do not change.

Nothing is public until the owner does the steps under "Switch it on".

## Look at it first

```bash
cd web && npm ci && cd ..
scripts/pages/build.sh                  # makes the site in web/.artifacts/pages and checks it
node scripts/pages/smoke.mjs            # opens it in a headless browser, as GitHub would serve it
```

The second command needs a browser once: `cd web && npx playwright-core install chromium`.

## What becomes public

Everybody on the internet can open the site, also when the repository is private. The site holds:

- every screen of the web app, also the gallery and all pages under `/lab`
- all sample data in `web/src/data`, also what no screen shows at first
- all files in `web/public`: pictures, fonts, 3D models, licence texts
- three setting files that the System page shows: `modules/harnesses/roles.toml`, `modules/repos/vetaos.toml` and `engine/deploy/rig/compose.rig.yml`

**Read these before you switch it on.** They are in the site today, and no script can tell if they are private:

- The timetable in `web/src/data/school.ts` has courses, times and rooms, and the Life page shows it. If it is your real week, it tells strangers where you are. Change it first.
- A first name is in `web/src/data/settings.ts`, `web/src/stations/settings/SettingsStation.tsx` and `modules/harnesses/roles.toml`.

The repository is public already, so these texts can be read there too. A website is much easier to find.

`scripts/check-public.sh` runs at the end of every build and stops it when the site holds a home-folder path, a private network address, an e-mail address, a password or a token. It shows a find only by kind, place and length, because everybody can read the logs.

It looks for patterns, so it does not know a name, a room or a street by itself. Give it your own words, one on each line, and it fails on them too:

```bash
VETA_PRIVATE_WORDS=$'First Last\nRoom 12' scripts/pages/build.sh
```

Do not write these words into a file of this repository. It cannot see text that is drawn in a picture, or packed inside a font.

## Switch it on

1. In the repository on GitHub open **Settings**, then **Pages**. Under "Build and deployment" set **Source** to **GitHub Actions**.
2. Open **Settings**, then **Environments**, then **github-pages** (GitHub makes it in step 1 or at the first run). Let only the branch `main` deploy.
3. Copy `scripts/pages/pages.yml.txt` to `.github/workflows/pages.yml` and merge that into `main`.

From then on each change on `main` publishes the site again. A pull request only builds and checks it. You can also start it by hand under **Actions**, **Pages**, **Run workflow**.

The build may only read the code. Only the deploy job may write to Pages, and it runs only for `main`. There is no secret to add.

## Switch it off

1. Open **Actions**, then **Pages**, then the menu with the three dots, and choose **Disable workflow**. Do this first, or the next change on `main` publishes the site again.
2. Open **Settings**, then **Pages**. In the menu next to "Your site is live at" choose **Unpublish site**.

To remove it for good, also delete `.github/workflows/pages.yml`. Copies that others or search engines made stay with them.

## Good to know

- **Deep links.** GitHub Pages knows only files. For any other path it sends `404.html`, and that is a copy of the app, so `/vetaos/engine/map` opens the right screen. The browser still notes status 404 for the page itself, so search engines may not list such links.
- **Live data.** When a visitor asks for live data, the page answers "unavailable" by itself. No request is sent.
- **Saved settings.** The site keeps a visitor's look settings in their own browser. All Pages sites of one owner share that store.
- **Another name.** The workflow takes the base from the repository name. By hand: `scripts/pages/build.sh /other-name/`. For a custom domain the base is `/`, so change that line in the workflow.
- **New files in `web/public`.** Write `publicUrl('/assets/x.webp')` from `web/src/publicPath.ts`. Plain strings that begin with `/assets/`, `/js/`, `/vendor/` or `/LICENSES/` also work: the build adds the base. A path that is put together from pieces needs `publicUrl`. `smoke.mjs` opens every screen and every lab page and finds a link that leads out of the site.

Sources: [publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site), [unpublish a site](https://docs.github.com/en/pages/getting-started-with-github-pages/unpublishing-a-github-pages-site), [deploy-pages permissions](https://github.com/actions/deploy-pages/blob/368f82528645a54fb793d4d04e342629a3f51346/README.md).
