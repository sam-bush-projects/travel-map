---
spec: docs/specs/public-launch.md
---

# public-launch: handoff

## Plan

Reviewed 2026-12-30 by the main session. W is `packages/web/`. Tests: `W/test/public-launch.e2e.test.ts`, and AC-1 in `packages/harness/test/public-launch.test.ts`.

**Slice 1** (over the target on purpose: the site is never public without its headers and privacy page)

- **AC-1:** `publish.yml` runs only on a push to `main`, with `contents: read` and the `production` environment. Checkout v7 without kept credentials. The token is in the publish step's `env` alone, after the build. `W/wrangler.json` publishes only `./dist`, with no script, no `workers.dev` or preview address, and the one custom domain.
- **AC-2:** `openSite()` in `W/test/browser.ts` sends the built `_headers` with every response (`/*` only; no file means no headers), so every browser test runs under them. The refusals aim at a second local server that counts hits: none, and a `securitypolicyviolation` each. A control with `bypassCSP` must get hits.
- **AC-3:** JavaScript off, 360 and 1280 px, one assertion for each point in the spec, no cookies.
- **AC-4:** choose a file, open the link, and the first tab still has the replay.
- **Source:** `W/public/_headers`, `privacy.html` and `pages.css` (shared with the guide), a "Privacy" link in the panel of `index.html`, `W/wrangler.json`, and `.github/workflows/publish.yml`.
- **Policy:** everything off but the site's own files, blob workers (MapLibre), `data:` pictures and inline styles. Never `unsafe-eval`, and `bypassCSP` only in the control.
- **Docs:** `security-paths.txt` gets `**/_headers` and `**/wrangler.json`; `docs/setup.md`, `AGENTS.md`, `README.md`, `W/AGENTS.md`, `packages/harness/AGENTS.md`.

**Slice 2**

- **AC-6:** one sentence on the map page, compared with `REGIONS`. The map must keep half of a 360 x 640 screen, so shorten words, never the test.
- **AC-7:** `W/public/guide.html`, with an `id` for each kind of refusal.
- **AC-8:** `timeline-file.ts` gives each refusal a fixed help id; `import.ts` adds the link with DOM calls, never `innerHTML`. Follow each link in the test.
- **AC-4:** add the guide to the same test. The dialog keeps exactly two lists.
- **Contract, added 2026-12-30** (so that tests and source agree):
  - Help ids in `guide.html`, each on a heading with its help under it: `not-json`, `takeout`, `empty`, `no-travel` (nothing in it can be read), `unopened` and `other-places` (travel, but on neither map or only on the other one).
  - Every refusal of a file ends with a link in the status box, `./guide.html#<help id>`, `target="_blank"`, named "Help with this file". The refusal's own words stay as they are. A host never sees the part after `#`, so it can't learn which refusal it was.
  - In the export steps, a link named "Full guide" to `./guide.html`, in a new tab.
  - The panel says "Only travel in Utah and Japan can be shown." on both maps, before a file is chosen. worldwide-map slice 5 replaces it.
  - The guide's date and phones: iPhone, 28 December 2026 (Sam). Android: Sam checks it before merge; until then the page holds the build date, and the PR waits for Sam.
  - The guide also covers: Timeline must have been on, deleted travel can't be exported, finding the file again (Downloads on Android, the Files app on iPhone), and moving it to a computer without a public link (a cable, or a direct phone-to-computer transfer).
  - `/guide` gets its `no-transform` rule in `_headers`, which makes this a security-reviewed change.

**Answers**

1. `wrangler` is a dev dependency at an exact version, so the lockfile pins what runs beside the token.
2. The guide needs a true date for the Android steps. Ask Sam to check them before slice 2 merges.
3. The account ID comes from the environment variable `CLOUDFLARE_ACCOUNT_ID`: not a secret, but not in the repo either.

## Slices

| #   | State     | Branch                         | PR       |
| --- | --------- | ------------------------------ | -------- |
| 1   | merged    | `claude/project-thread-07qkb9` | #88, #94 |
| 2   | in review | `claude/project-thread-nm0owm` |          |

## Next session

Start line: `Close docs/specs/public-launch.md`, in a new session from latest main, after slice 2 merges.

Now: slice 2 is in review on `claude/project-thread-nm0owm`, nothing uncommitted. Next action: before it merges, Sam tries the Android steps on their phone (AC-9), and the date in `guide.html` is made true. Then record AC-9 in the spec and `docs/setup.md`. After the merge, check that the live `/guide` has no Cloudflare scripts, mark slice 2 merged, set the spec to `implemented`, and delete this file. Open follow-up: Sam confirms that the `production` environment allows only `main` (its row in `docs/setup.md`).

Read: the spec and this plan.

Lessons: files in `W/public/` need no Vite change. Every new page needs its own rule in `W/public/_headers`, or the harness test fails. Run the browser suite in parts: it takes several minutes. At 360 x 640 an empty export's refusal leaves the map about 6 px above its limit.
