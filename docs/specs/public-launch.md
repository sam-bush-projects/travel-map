---
status: implemented # draft | approved | implemented | superseded
phase: product
packages: [web, harness]
evidence-date: 2026-12-29
---

# public-launch: the site online, with a privacy page and an export guide

## Problem

The site works, but only in private previews. Nobody else can open it. A stranger who does will be asked for their location history, so they need to see why that is safe, how to get the file, and that only Utah and Japan can be shown so far.

## Scope

**In:**

- The site at a public address, updated after every merge to `main`.
- Headers that make the browser refuse any connection to another host.
- A privacy page, with the map data credits and their licence.
- A full export guide, with help for the usual problems.
- Plain words, before a visitor exports anything, that only travel in Utah and Japan can be shown.

**Out:** (each item says where it goes instead)

- Maps of anywhere else → the worldwide map spec.
- Saving, sharing a picture, hiding home, and the picture a shared link shows → the saving and sharing spec.
- Counting visitors → a later spec, if wanted.
- Older Google Takeout files → a later spec. The guide says they can't be read.
- Announcing the site → Sam, whenever they choose.

## Behaviour

- **Address.** The site opens at the address under Decisions, over HTTPS. No sign-in.
- **Updates.** A push to `main` builds the site and publishes it. A pull request never publishes. The merge queue has already run every check on that commit. A failed publish leaves the last version online. To undo a change, revert its pull request.
- **Connections.** The headers let a page load only from its own host. The site sets no cookies and has no analytics, and Cloudflare's own page script and error reports are off for it.
- **Privacy page.** It says, in short sentences:
  - The file is read in the browser. It is never uploaded, stored or logged, and reloading forgets it.
  - There are no accounts, cookies or analytics.
  - The host, Cloudflare, handles each visitor's IP address and the pages asked for, as any host does. None of it comes from the file.
  - How to check: open the map, turn on airplane mode, then choose the file. It still replays.
  - Where to ask a question: the repository's issues, with a warning never to attach a Timeline file there.
  - The map data credits, with the Open Database License that OpenStreetMap data is under.
- **Export guide.** The steps now in the panel, plus: Timeline has to have been on, travel already deleted can't be exported, how to find the file again, how to move it to a computer without a public link, and what each refusal means. Google can rename its menus, so the guide shows the date its steps were last checked, and on which phones.
- **On the map page.** The panel says which maps there are. The export steps link to the guide, and the page links to the privacy page. Both open in a new tab, so a visitor's replay is not lost. They need no JavaScript.

## Acceptance criteria

- **AC-1:** Given the publish workflow, when it is read, then it runs only on a push to `main`, gives the Cloudflare token to the publish step alone, and publishes only the built site. — `packages/harness/test/public-launch.test.ts`
- **AC-2:** Given the built site served with its own headers file, when a visitor opens each map and replays a made-up file, then both replays run, and a script, picture or request aimed at another host is refused by the browser. — `packages/web/test/public-launch.e2e.test.ts`
- **AC-3:** Given the built site at 360 px and 1280 px wide with JavaScript off, when a visitor opens the privacy page, then it says each thing listed under Behaviour, sets no cookie, and never scrolls sideways. — `packages/web/test/public-launch.e2e.test.ts`
- **AC-4:** Given a visitor whose own travel is on the map, when they open the privacy page or the guide, then it opens in a new tab and their replay is still there. — `packages/web/test/public-launch.e2e.test.ts`
- **AC-5 (live procedure):** Given the merged site, when a human runs `curl -sI https://<address>/`, then the output shows `HTTP/2 200` and `content-security-policy`, and no `set-cookie`, `nel` or `report-to`. When the owner opens the address on a phone, turns on airplane mode and chooses their file, then it replays. The owner never sends the file. — results recorded below after merge.
- ~~**AC-6:** Given the built site at 360 px and 1280 px wide, when the map page opens, then it says that only travel in Utah and Japan can be shown, the map keeps half the height, and nothing scrolls sideways. — `packages/web/test/public-launch.e2e.test.ts`~~ Replaced by [worldwide-map](worldwide-map.md) AC-11.
- **AC-7:** Given the built site with JavaScript off, when a visitor opens the guide, then it shows the steps for Android and iPhone, the date they were checked, and help for each kind of refused file. — `packages/web/test/public-launch.e2e.test.ts`
- **AC-8:** Given an empty export, an older Takeout file, or a file that isn't JSON, when a visitor chooses it, then the refusal links to the guide's help for it, and no message contains text from the file. — `packages/web/test/public-launch.e2e.test.ts`
- **AC-9 (live procedure):** Given the public guide and an Android phone, when the owner follows its steps, then each step matches the phone and the file replays, or the owner lists what differs. The iPhone steps passed on 2026-12-28 (timeline-import AC-12). — results recorded below after merge.

## Slices

| #   | ACs                          | What ships                                                                                                                             | Est. core lines |
| --- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the site online with its headers and privacy page. They stay together so that the site is never public without them. | 380             |
| 2   | AC-7, AC-8, AC-9             | The export guide, and clear words about which maps there are.                                                                          | 320             |

AC-4 covers the privacy page in slice 1. Slice 2 adds the guide to the same test.

## Open questions

Each has a default answer that applies if nobody answers.

- **What is the public address?** → default: A.

  | Option                                             | Basis              | Evidence                                                                                                                                            | Source                                                           |
  | -------------------------------------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
  | **A. `travel-map.samuelbush.me` (recommended)**    | practice, judgment | Cloudflare advises a custom domain for a live site. Sam already has this one there, so it costs nothing. It shows Sam's name. A later move is easy. | https://developers.cloudflare.com/workers/configuration/routing/ |
  | B. The free `workers.dev` address on Sam's account | practice           | Also free, with nothing to set up, but Cloudflare means it for hobby projects, and it shows Sam's account name.                                     | https://developers.cloudflare.com/workers/configuration/routing/ |
  | C. A new domain                                    | judgment           | The easiest to remember, and separate from Sam's name. Sam has to choose it, buy it and renew it every year.                                        |                                                                  |

- **Where is the site hosted?** → default: A.

  | Option                                       | Basis    | Evidence                                                                                                                                             | Source                                                                                 |
  | -------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
  | **A. Cloudflare static files (recommended)** | practice | Requests for static files are free and unlimited, and a headers file is supported. Sam's account and domain are already there.                       | https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/       |
  | B. GitHub Pages                              | practice | Free for a public repository, with a soft limit of 100 GB a month. Its documentation says visitors' IP addresses are logged and stored for security. | https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits |

- **How does a change go live?** → default: A.

  | Option                                                            | Basis              | Evidence                                                                                                                                                            | Source                                                                        |
  | ----------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
  | **A. A GitHub workflow publishes after each merge (recommended)** | practice, judgment | Cloudflare documents it. The repository's workflows already check out its SHA-256 history. It needs a Cloudflare token stored in GitHub, which only `main` can use. | https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/ |
  | B. Cloudflare watches the repository and publishes                | practice, judgment | No token in GitHub. Its documentation doesn't say if it can read a SHA-256 repository, so it may not work here.                                                     | https://developers.cloudflare.com/workers/ci-cd/builds/                       |
  | C. Sam starts each publish by hand                                | judgment           | The most control, but fixes wait for Sam.                                                                                                                           |                                                                               |

## Decisions

Product-owner decisions, dated.

- 2026-12-25: a free public website, with everything processed on the visitor's device, no upload and no accounts (from `replay-prototype`).
- 2026-12-29: Sam chose the public launch as the next piece, knowing that visitors can replay only Utah and Japan travel.
- 2026-12-30: spec approved by Sam as written, at `travel-map.samuelbush.me`, with the default answers to the other questions: Cloudflare's static files, and a GitHub workflow that publishes after each merge.
- 2026-12-30: Web Analytics stays on for the zone, because chin-up counts its visits with it. Claude's correction, told to Sam in the project thread. The aim is unchanged: `_headers` keeps the script out of our pages.
- 2026-12-30 (the building session, not Sam): AC-6 is struck through and out of slice 2. It follows the approved [worldwide-map](worldwide-map.md) spec, which replaces it: the front page is the world map, so no page says that only Utah and Japan can be shown.

## Dependencies

- [timeline-import](timeline-import.md): reading the file, its messages and the export steps.
- Sam's steps before slice 1 merges. The pull request adds them to `docs/setup.md`:
  1. In Cloudflare, make an API token with Workers Scripts edit on the whole account and Workers Routes edit on `samuelbush.me` only. (Corrected 2026-12-30: a token limited to the domain made chin-up's publish fail.)
  2. In a terminal where `gh` is signed in, make an environment that only `main` can use, and store the token there. The last two commands ask for the account ID and the token, so the token is never in a file or a chat:

     ```sh
     R=repos/sam-bush-projects/travel-map/environments/production
     echo '{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' | gh api -X PUT "$R" --input -
     gh api -X POST "$R/deployment-branch-policies" -f name=main
     gh variable set CLOUDFLARE_ACCOUNT_ID --env production -R sam-bush-projects/travel-map
     gh secret set CLOUDFLARE_API_TOKEN --env production -R sam-bush-projects/travel-map
     ```

  3. In Cloudflare, turn off Network Error Logging for the zone, if it is on. (Corrected 2026-12-30: Web Analytics stays on, because chin-up uses it. `_headers` keeps its script out of our pages.)

- Google publishes no full export steps that we could find, so AC-9 checks them on a phone.

## Live procedure results

**AC-5**, 2026-12-30, after the first publish:

- `curl -sI https://travel-map.samuelbush.me/` showed `HTTP/2 200` and `content-security-policy`, and no `set-cookie`, `nel` or `report-to`.
- In Chrome with a phone-sized window, offline, a made-up file replayed on the live Utah and Japan maps. No request left after the file was chosen.
- Cloudflare added two scripts of its own to the pages: Web Analytics and a bot check. The content security policy blocked both. `no-transform` in `_headers` asks Cloudflare not to add them; check it after the next publish.
- Checked again after [PR 94](https://github.com/sam-bush-projects/travel-map/pull/94) published: no Cloudflare scripts on `/`, `/?region=japan` or `/privacy`. Both live maps replay offline with no console errors.
- Checked again after [PR 99](https://github.com/sam-bush-projects/travel-map/pull/99) published: `/`, `/?region=japan`, `/privacy` and `/guide` all show `HTTP/2 200` and `content-security-policy`, with no `set-cookie`, `nel`, `report-to` or Cloudflare scripts. In Chrome, an empty export's link opened its help in the live guide.
- The owner's phone, in airplane mode: "Works well offline" (Sam).

**AC-9**, 2026-12-30, before slice 2 merged: pass. The owner followed the guide's Android steps, sent to them in the project, on a Google Pixel 11 Pro, and chose the file on the live site: "It worked" (Sam). They named no step that differed. The live guide has the same steps.
