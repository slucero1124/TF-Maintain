# TF-Maintain — Trello Power-Up

Maintenance-routine Power-Up for the UC Davis Tech Foundry (Davis/GBSF + Aggie Square, Sacramento). Staff and student workers check off recurring maintenance on Trello cards: machine cards (HAAS UMC 500, Kern lasers…), fleet cards (FDM printers, Formlabs SLA), and facility chore cards (sweeping, dusting, stock checks). Sibling of TF-Recharge, TF-Message, TF-Manufacture; same chassis, same visual language.

**Current version: 0.15** — the whole Power-Up is the single file `tf-maintain.html`. There is no build step: edit the file, bump `VERSION`, test, push.

## Owner shorthand

- **"send it" means "okay, go"**: proceed with the build or the step just discussed.
- Steven (owner) is not a developer: plain language, decisions first, short and direct.

## Non-negotiable conventions

1. **Bump `var VERSION` on every functional or visual change.** Versions stay `0.X` (0.9 → 0.10 → 0.11 …) unless Steven says otherwise. The card-back section title is `TF-Maintain v<VERSION>`; it is how Steven confirms GitHub Pages / Trello caches caught up.
2. **Palette:** Trello dark-card grays plus blue (`#579dff` / light `#0c66e4`). **Amber is approved for overdue and open issues** (owner decision for this Power-Up) and for warnings; nothing else. Monochrome line-SVG icons, no emoji. Light mode via `[data-color-mode="light"]`.
3. **Card back is one-tap only.** No input fields on the face. Notes, readings, backdating and editing hand off to the expanded view (opened at that task with `&task=<id>&do=log`).
4. **Refuse, never truncate.** Card data cap `MAX_BYTES = 3900`; every change goes through `mutate()`, which rolls back and warns if over. History is trimmed only by archiving into a card comment.
5. **Deterministic, signed face URL.** No cache-busters, nothing volatile in `?view=summary&d=…` (lesson from TF-Message v1.19). Data `{m, q, n}` = mnt, comment high-water mark, member tag. Always pass it through `t.signUrl` (v0.4 bug: unsigned faces could not `sizeTo` or read the theme). Every `TrelloPowerUp.iframe()` call passes `tpOpts()` ({appKey, appName}); without it `getRestApi()` throws and Authorize silently does nothing (v0.5 bug).
6. **Simulation-first.** `node test/run.js` must pass before shipping (Playwright + mock Trello; see Verification).
7. **Built-in templates are starting points**, one per kind of machine or area (v0.12 combined and re-sorted; groups in order, templates alphabetical within each): **3D printing**: DLP, FDM, MJF, PolyJet, SLA 3D printer · **Machining and cutting**: CNC machining (HAAS mill + routers + manual mill/lathe; no probe calibration), Laser cutter (CO2 + fiber), Vinyl cutter, Waterjet · **Other equipment**: Injection molding, Press brake, UV printer, Vacuum former · **Facility**: Cleaning and organization, Dust and fume extraction, Restocking, Safety checks, SLA post-processing area, Waste and recycling. Template names are generic (no brand/model); task names are verb-first, sentence case, unique within a template (tests enforce). The MJF template holds only shop-side tasks (the printer's software tracks its own maintenance). Intervals are sensible defaults, not manufacturer schedules; staff tune them per card. Board edits are keyed by template id, so renamed built-ins keep their old ids (`mf`, `pj`, `mjf`…) and merged ones got new ids (`cnc`, `laser`, `clean`).

## Decisions from the brainstorm (Nov 2026)

- Cards already exist; the Power-Up attaches to them. Any card without a routine shows "No maintenance routine · Add routine…". **No auto-suggested template** from the card title.
- Mostly one machine per card; FDM and SLA fleets share one card each (machines per task); student chore cards for facility tasks.
- Scheduling: calendar intervals, **from last completion** (default) or **fixed schedule**. A task **opens**, has a **window of N workdays**, then is **overdue**. Weekends never count. **Holidays are not skipped** (owner decision).
- Machines (v0.5): no card-level units list. Each task's **Applies to** is **Not specified** (default, one check) or **Specific machine(s)** (machine chips). A machine is **Model + Machine name** (e.g. `Bambu X1C` + `#2`), stored as the key `'Model|Machine'`; the face chip shows the machine name (or the model if unnamed). Since v0.7 machines are added only through the Model + Machine inputs (no pick-list of the card's machines); added machines show as chips with an × to remove. **Built-in templates never pre-populate machines** (every task lands as Not specified); board templates saved from a card keep whatever machines that card's tasks had.
- Owners: zero or more per task (roles, board members, `CONFIG.STAFF` names, or a typed "Other" name). None = anyone. `CONFIG.STAFF` (v0.9: Phyllicia, Olivia) is always offered; a name is skipped when a board member with that first name is already listed.
- Time needed (minutes) per task, shown on face, editor, template table, dashboard.
- Task edits are drafts: Edit turns into **Save / Cancel**; nothing is written until Save. Header **Cancel changes** restores the card as it was when the expanded view opened, then closes it.
- Adding from a template: a check-box per task (tasks already on the card start unchecked); can be done any number of times. Same for Copy from another card.
- Face groups: Open issues, Overdue, Due now, **Recently completed** (done in the last 24 h, tap to undo), then a one-line upcoming summary.
- Card-front badge **only when something is due (blue) or overdue (amber)**. No badge when all clear or when the card has no routine.
- Board button opens a **dashboard** of everything due/overdue plus open issues, filterable by site and owner.
- Completion = one tap (who + when). Optional note / reading / issue flag in the expanded view. Readings are optional (no Reading column in template tables since v0.5) and only for tasks that define a reading label.
- Issue flag: highlighted on card + dashboard **and posted as a Trello comment**.
- Owners per task (optional, several allowed): anyone, specific people (incl. typed names), or a role (`CONFIG.ROLES`: Engineer, Technician). **Labels only, no enforcement**: anyone can complete any task.
- Site is card-level (Davis / Aggie Square, or unset). No "Both" (owner decision, v0.5).
- History: recent entries on the card; older ones **archived to a card comment**. v0.14: when history passes `H_KEEP`/`H_BYTES`, **all** of it (except the last 24 h, kept for undo) goes into one archive comment and is replaced by a marker line ("N earlier entries … archived to a card comment"); an older marker becomes a line in the next archive. Right after posting, the connector rewrites `mnt` without the posted `q` text (with `mntq`), so storage frees immediately instead of on the next edit. v0.15: **Archive history** button beside the storage bar (`archiveNow()`) forces the same archive any time there are entries older than 24 h; refused with a pointer to Authorize when the member isn't authorized (an unposted archive would take more space, not less); resets the Cancel-changes baseline; polls `mntq` to show storage freed once the connector posts.
- Templates: built-ins editable board-wide; any card's routine can be saved as a board template; "Copy from another card". Applying copies: **later template edits never change existing cards.**

## Architecture: five modes, one file

| Mode | Loaded as | Does |
|---|---|---|
| connector | bare URL, hidden iframe | `card-badges`, `card-back-section`, `board-buttons`; BroadcastChannel `tf-maint` relay (`save`, `saveT`, `open`); posts queued comments via REST |
| summary | `?view=summary&d=…` | Card face. One-tap check, machine chips, flag, clear issue, undo (24 h). Saves by relay to the connector **and** direct `t.set` (idempotent) |
| editor | `?view=editor[&task=&do=log]` | Expanded view: site, tasks (edit/log, Save/Cancel drafts), Cancel changes, open issues, history, templates, picker |
| dash | `?view=dash` | Board dashboard (REST read of all cards' pluginData) |
| standalone | file opened directly | Editor with `localStorage`; `?view=dash` standalone shows the local routine |

A `<head>` pre-paint script tags `<html>` with `v-summary|v-editor|v-dash|v-connector|v-standalone`; CSS shows only that view's root.

## Data model

Card shared `mnt` (compact keys):
```
{ v:1, s:'davis'|'as'|'',
  k:[{ i, n, ev:'2w'|'1m'|'10d', w:windowWorkdays, md:'l'|'f', an:'YYYY-MM-DD' (fixed anchor),
       ap:'m' + m:['Model|Machine',…] (specific machines) | absent (not specified),
       tn:minutes, rd:readingLabel, ow:[owners],
       ld:'YYYY-MM-DD', lu:{machineKey:'YYYY-MM-DD'}, c:created }],
  h:[{ k:taskId, d:epochSec, by, u:[machineKeys]?, p:previous ld (string | {key:prev}) for undo, nt?, r?, f? }
     | { ar:queuedCommentId, d, n:entries archived, a:first d, z:last d } ],   // archive marker (v0.14)
  fl:[{ i, k, d, by, u?, nt? }],          // open issues
  q:[{ i:epochMs, x:commentText }] }      // comments waiting to post
```
Card shared `mntq` = `{h: id of last posted comment}`, written **only by the connector**, so stale face/editor copies can't re-post. Writers prune `q` items `<= h`.
Board shared `mntT` = `{id: {n, k:[tuples]}}`: board templates; a key equal to a built-in id is that built-in's board edit ("Revert to built-in" deletes it).

`norm()` migrates v0.1–0.4 data: card `u` + `ap:'u'` → `ap:'m'` with keys `'<unit>|'`; `lu`, history `u/p`, flag `u` re-keyed; `ow` string → array; site `both` → unset.

Template task tuple: `[name, interval, window, machines, readingLabel, [owners], schedule, minutes]` where machines is `'u'` (all of the template's `u` models), an array of keys, or `''`, and schedule is `''` (from last), `'f:m1'` (fixed, day 1 monthly), `'f:w1'` (fixed weekly from Monday), or `'fYYYY-MM-DD'` (saved anchor). Template anchors resolve to the next occurrence on/after today so new tasks never start overdue. Never-done from-last tasks open on the day they're added (staff can set "Last done" in Edit).

## Scheduling (`slotStatus`)

- From last: `open = nextWorkday(lastDone + interval)`; never done → `open = nextWorkday(created)`.
- Fixed: occurrences `anchor + k·interval` (month math clamps, e.g. Jan 31 → Feb 28); done on/after the current occurrence → upcoming; missed occurrences collapse into the current one.
- `due = windowEnd(open, w)` (w workdays counting the open day). `today < open` → up; `<= due` → due; else over.
- Specific-machine tasks evaluate each machine; task status is the worst machine; `doneN/total` = machines not yet due again.
- `window.__TODAY = 'YYYY-MM-DD'` pins "today" (tests only).

## REST API (needed for comments, dashboard, copy-from-card)

`CONFIG.APP_KEY` is **set as of v0.2** (key is public by design; the secret is never stored). If it is ever cleared, everything else still works; comments queue on the card (visible count in the editor) and the dashboard/copy show setup text. Setup:
1. trello.com/power-ups/admin → TF-Maintain → API key → generate; add the GitHub Pages origin as an allowed origin.
2. Put the key in `CONFIG.APP_KEY`, bump version, ship.
3. Each member taps "Authorize TF-Maintain" once (editor history section or dashboard).

Authorization (v0.8): **not** `t.getRestApi().authorize()` (in v0.5–0.7 its pop-up landed back on our own page and never returned the token). `restAuthorize()` opens `trello.com/1/authorize?…&callback_method=postMessage&return_url=<origin>` (Trello's documented client.js flow), takes the token from Trello's `postMessage` (origin `https://trello.com`, source = the pop-up), and saves it per member with `t.storeSecret('tfm_token')`. `restToken()` reads it with `t.loadSecret` in any frame (falls back to the library's token). `boot()` also accepts a `#token=` fragment redirect and hands it to `window.opener`. Can't be tested against real trello.com from the cloud container (host blocked); the mock covers the message path.

Known gap: two members viewing the same card at the same moment could both post the same queued comment (connector flush is per-browser). Rare; revisit if seen.

## Verification

```bash
node test/run.js
```
Uses the pre-installed Playwright/Chromium (don't `npm install playwright` in the cloud container). Serves the repo locally, replaces `p.trellocdn.com` with a mock `TrelloPowerUp` (shared `__store`, `__sets`, `__modals`, `__caps`), intercepts `api.trello.com`, pins today to Fri 2026-11-20. Covers: syntax of both script blocks, scheduling math, archive/refuse/prune rules, standalone editor flows, v0.4→0.5 migration, card face taps + relay + undo + machine chips + Recently completed + flag + handoffs, template check-boxes, draft Save/Cancel, Cancel changes, connector capabilities/deterministic URL/badges/relay/comment flush, dashboard filters. Screenshots land in `test/shots/` (git-ignored).

## Deploy

Served by GitHub Pages from this repo (`slucero1124/TF-Maintain`): `https://slucero1124.github.io/TF-Maintain/tf-maintain.html` once Pages is enabled on `main`. Trello Power-Up admin: iframe connector URL = that file; capabilities **Card Badges**, **Card Back Section**, **Board Buttons**. Toggle the Power-Up off/on after connector changes.

## Backlog

- Confirm the allowed origin `https://slucero1124.github.io` is set on the API key page, and that each member has authorized.
- Flag from the face is only on visible rows (overdue/due/done today); upcoming tasks are flagged from the expanded view.
- Possible: Trello due date sync, holiday/closure list, "Next: date" quiet badge (both declined for v0.1).
