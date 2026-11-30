# Regimental Duty Roster (Windows desktop app)

Lightweight Electron app (plain HTML/CSS/JavaScript, no frameworks) that allocates regimental guard duties for
**Moran Gate, Moran Admin Block, CSOC, DC/CCTV and Forensic**, tracks who is on **Leave / Pass / Sick Off / Off**,
and produces a fair roster that you can edit, print and export to CSV (Excel).

## Run on Windows (no install)

**Option A – single file:** double-click `RegimentalDutyRoster-1.0.0-portable.exe`.
It unpacks itself each time it starts, so the first window can take 5–10 seconds.

**Option B – faster start:** unzip `RegimentalDutyRoster-1.0.0-win32-x64.zip` to a folder (e.g. `C:\DutyRoster`), open the
folder and double-click `Regimental Duty Roster.exe`. Right-click it → *Send to → Desktop (create shortcut)* for a desktop icon.

The app is not code-signed, so Windows SmartScreen may show "Windows protected your PC". Click **More info → Run anyway** (once).

Your data is saved automatically to `%APPDATA%\Regimental Duty Roster\roster-data.json` (the exact path is shown on the
*Posts & rules* tab). Use *Backup data (JSON)* there to keep a copy or move it to another PC.

## How to use

1. **Personnel** – add, edit or remove people (service number optional, rank, name). Tick the posts each person can stand.
   Untick *Active* to keep someone on file without allocating them (Ndungu and Langat start inactive).
2. **Availability** – add Leave / Pass / Sick Off / Off with From–To dates. People are never allocated on those dates.
3. **Last weekend** – tick who worked the previous weekend (Fri–Sun), or click *Tick from saved history*.
4. **Roster** – choose From/To, click **Generate**.
   * Choosing a name in any cell **pins** it (📌, blue). Generate keeps pinned cells and fills the rest. Click 📌 to unpin.
   * You can change any cell after generating. Red cells break a hard rule (on leave, two duties in a day, not in the post's pool);
     amber cells are warnings (two days running). Hover a cell to see why.
   * **Reshuffle** gives a different but equally fair roster. **Clear unpinned** empties everything except pins.
   * The right-hand panel shows duties per person, the fairness range per rank group, who got their weekend and all warnings.
   * **Save to history** when the roster is final, so next week's weekend-off and back-to-back checks know who worked.
   * **Export CSV** (opens in Excel) and **Print** (A4 landscape, with signature lines; choose "Microsoft Print to PDF" for a PDF).
5. **Posts & rules** – rename posts, change slots per day, active days (Forensic is Mon–Fri), allow back-to-back
   (DC/CCTV), rank preference per slot (Gate = `sgt,sgt,cpl`), add new posts. Rules: weekend = Fri–Sun (or Sat–Sun), avoid
   two days running, and advanced weights.

## Allocation rules

Hard rules (never broken by the generator): one duty per person per day; only people in a post's pool (CSOC pool,
DC pool, Forensic list…); nobody on Leave/Pass/Sick Off/Off; no Forensic on Sat/Sun; pinned cells are kept.

Soft rules (followed where staffing allows, otherwise reported as warnings):
* no duty two days running (DC/CCTV may run consecutive days on the same post);
* anyone who worked any day of last weekend gets Fri–Sun off; if not possible, at least Sat–Sun off;
* duties balanced within each rank group (people with the fewest duties so far are chosen first);
* Gate prefers 2 sergeant-level + 1 corporal-level, Admin Block a sergeant.

Method: 150 randomised greedy passes (hardest-to-fill slot first, lowest penalty score wins), then the best few are
polished by trying single replacements and same-day swaps. It is deterministic for a given seed.

## Build from source

Requires Node.js 18+.

```
npm install
npm start            # run the app
npm test             # generator tests for 01/12/2026 – 08/12/2026
npm run dist         # Windows portable .exe -> release-out/
npm run pack:zip     # alternative: unpacked win32-x64 folder via @electron/packager -> pack-out/
```

`npm run dist` works on Windows directly, and also on Linux/macOS without Wine (exe metadata/icon editing is disabled
via `signAndEditExecutable: false`).

## Files

* `main.js` – window, saving/loading the JSON data file, save/open dialogs (IPC)
* `preload.js` – safe bridge between window and main process
* `src/generator.js` – allocation engine + rule checker (also used by the tests)
* `src/seed.js` – starting personnel, pools, statuses, last-weekend list, pins for the 01–08/12/2026 roster
* `src/index.html`, `src/styles.css`, `src/app.js` – user interface
* `test/test-generator.js` – headless tests

## Automatic Windows builds (GitHub)

Every push to `main` runs `.github/workflows/release.yml` on a Windows runner: it installs, runs the tests, builds the
portable exe and the zip, and attaches both to the GitHub release `v<version>` (version from `package.json`).
To publish a new version, bump `"version"` in `package.json` and push. It can also be run by hand from the Actions tab.
