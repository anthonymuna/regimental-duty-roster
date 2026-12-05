# Regimental Duty Roster (Windows desktop app)

Lightweight Electron app (plain HTML/CSS/JavaScript, no frameworks) that allocates regimental guard duties for
**Moran Gate, Moran Admin Block, CSOC, DC/CCTV and Forensic**, tracks who is on **Leave / Pass / Sick Off / Off**,
and produces a fair roster that you can edit, print and export to CSV (Excel).

## Run on Windows (no install)

**Option A – single file:** double-click `RegimentalDutyRoster-1.3.2-portable.exe`.
It unpacks itself each time it starts, so the first window can take 5–10 seconds.

**Option B – faster start (this is the build that can update itself):** unzip `RegimentalDutyRoster-1.3.2-win32-x64.zip` to a folder (e.g. `C:\DutyRoster`), open the
folder and double-click `Regimental Duty Roster.exe`. Right-click it → *Send to → Desktop (create shortcut)* for a desktop icon.

The app is not code-signed, so Windows SmartScreen may show "Windows protected your PC". Click **More info → Run anyway** (once).

Your data is saved automatically to `%APPDATA%\Regimental Duty Roster\roster-data.json` (the exact path is shown on the
*Posts & rules* tab). Use *Backup data (JSON)* there to keep a copy or move it to another PC. Installing an update
replaces the program folder only. That data file is not touched.

The header shows the version (v1.3.2) and **Check for updates**. On launch, and when you click that button, the app
asks GitHub for the latest release of `anthonymuna/regimental-duty-roster` (`https://api.github.com/repos/anthonymuna/regimental-duty-roster/releases/latest`, no token).
The status line reads checking, up to date, update available vX, downloading with a percent, or ready. **Install & restart**
downloads are already in a temp folder by then: a helper waits until this app exits, copies the new unzipped `win32-x64` build
over this folder, and starts it again. The helper is started outside the app, then this process quits. It writes
`%APPDATA%\Regimental Duty Roster\update.log`, and the header shows **Last update: success** or **failed (see log)**.
v1.3.1 is the first build whose Install & restart copies the new files and opens the app again. If you already run that zip, **Check for updates** installs v1.3.2.
v1.3.0 and earlier still close without copying files, so unzip v1.3.2 by hand once if you are on one of those.
From then on the app downloads `RegimentalDutyRoster-<version>-win32-x64.zip`. If the computer is offline or the release cannot be read, the status is **could not check for updates**. The
single-file portable exe does not replace itself this way.

## How to use

1. **Personnel** – add, edit or remove people (service number optional, rank, name, department). Tick the posts each person can stand.
   Untick *Active* to keep someone on file without allocating them (Ndungu and Langat start inactive). Department is optional
   free text; the box lists departments you have already typed. People with no department count as Unassigned and are
   used only after every named department has had a turn. The roster warns with their names.
2. **Availability** – add Leave / Pass / Sick Off / Off with From–To dates. People are never allocated on those dates.
3. **Last weekend** – on the Roster screen (and on the Last weekend tab) every person is listed. Ticks start from whoever
   was on any post on Fri–Sun in saved history, and you can change them. Ticked people get Fri–Sun off where there are
   enough other people. Unticked people can work the weekend. A warning names anyone ticked who still has to work a weekend day.
4. **Roster** – choose From/To, click **Generate**.
   * Choosing a name in any cell **pins** it (📌, blue). Generate keeps pinned cells and fills the rest. Click 📌 to unpin.
   * You can change any cell after generating. Red cells break a hard rule (on leave, two posts in one day, any duty the day after a 24-hour post, not in the post's pool).
     Amber cells are warnings. A dashed cell was left empty because nobody could take it without breaking a rule; the warning list says why. Hover a cell to see the detail.
   * **Reshuffle** gives a different but equally fair roster. **Clear unpinned** empties everything except pins.
   * The right-hand panel shows duties per person, the fairness range per rank group, who got their weekend and all warnings.
     A **Duty count** table under the roster lists each person, their total, recent duties from the previous 14 days, and each post.
   * **Save roster** keeps this roster under **Previous rosters** with its dates. Older rosters stay. Generating again also keeps
     the previous one. Open **Previous rosters** to view a past roster read-only, then print or export it.
   * Saving updates the day-by-day record used for the 24-hour rest day and for last-weekend ticks. It does not delete older snapshots.
   * **Export roster to CSV** writes one row per person: `date,post,service_no,rank,name`. **Export grid** is the one-row-per-day sheet for Excel. **Print** is A4 landscape, with signature lines (choose "Microsoft Print to PDF" for a PDF).
   * **Generate next roster** sets From to the day after the last saved or imported duty, keeps the same number of days, and generates.
5. **Import a worked roster** – **Import roster** in the header, or on Previous rosters. The first line of the file must be exactly `date,post,service_no,rank,name`. Dates are `YYYY-MM-DD`. Posts are Moran Gate, Moran Admin Block, CSOC, DC/CCTV or Forensic (Gate, Admin and DC are accepted; spacing and capital letters do not matter). The preview shows the date range, a table by day, and anyone not already in personnel. Match is by service number first, then by rank and name. You can add those people as Available with a blank department: their rank comes from the file, and CSOC or DC/CCTV is ticked when they stood that post (any other post they stood is ticked too). You can edit them later. Saving replaces duties already stored on those dates, after you confirm. The roster is kept even when it breaks a rule; those breaches are listed (for example a 24-hour duty followed by any duty the next day). It then counts for the 24-hour rest day, for last-weekend ticks (people on Fri–Sun of the latest weekend in the file), and for fairness over the previous 14 days.

   ```
   date,post,service_no,rank,name
   2026-12-04,Moran Gate,41001,Sgt,Ada Okonkwo
   2026-12-04,Admin,41004,Sgt,Dan Ibekwe
   2026-12-04,CSOC,41005,Sgt,Eve Kamau
   2026-12-05,Forensic,41006,Sgt,Gina Mensah
   ```

   The names above are an example only. They are not people in the starting data.
6. **Posts & rules** – rename posts, change slots per day, active days (Forensic is Mon–Fri), rank preference per slot
   (Gate = `sgt,sgt,cpl`), add new posts. The rules note states the 24-hour rest day. Weekend = Fri–Sun (or Sat–Sun).
   A separate soft option avoids two days running after a day duty such as Forensic.

## Allocation rules

Hard rules (never broken by the generator):

* **24-hour rest.** Moran Gate, Moran Admin Block, CSOC and DC/CCTV are 24-hour duties. Anyone allocated to one of them on day D is not allocated to any post on day D+1. The previous day is read from this roster and from saved history.
* **Forensic is a day duty** (Monday–Friday only). Forensic on day D may be followed by Moran Gate or Moran Admin Block on day D+1.
* One post per person per day.
* Only people in a post's pool. CSOC: Muna, Mwakio, Sang, Odep, Mwangi and SSgt Omondi (Omondi is CSOC only). DC/CCTV: Murimi, Miano, Njogu, Bakari and SSgt Kalawa.
* Nobody on Leave / Pass / Sick Off / Off.
* Pinned cells are kept. A pin that breaks a hard rule is shown in red.
* If nobody can fill a slot without breaking a hard rule, the slot is left empty and flagged with the reason. The generator does not break the rule to fill it.
* **Department round-robin.** Each day the posts are filled one person per department, cycling through the departments. The starting department moves on by one day so the same department is not always first. A department gets a second person only after every department that still has someone eligible has one. Inside a department the person with the fewest duties (this roster plus the previous 14 days), then the least of that post, is chosen. People with no department are the Unassigned group and go last. The summary lists which departments are on duty each day. A warning names a department that had someone available but nobody on duty, and a department that got two people while another eligible department had none.

Soft rules (followed where staffing allows, otherwise reported as warnings):

* avoid a further duty the day after a day duty such as Forensic;
* anyone who worked any day of last weekend gets Fri–Sun off; if not possible, at least Sat–Sun off;
* duties shared as evenly as the hard rules allow. Eligible people are kept to the same total (a difference of one when the slots do not divide evenly). Counts from the previous 14 days are included, and each person is steered toward the post they have done least. Rank groups are still reported;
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

* `main.js` – window, saving/loading the JSON data file, save/open dialogs, update check (IPC)
* `preload.js` – safe bridge between window and main process
* `src/generator.js` – allocation engine + rule checker (also used by the tests)
* `src/roster-csv.js` – import and export of a worked roster as `date,post,service_no,rank,name`
* `src/migrate.js` – opens a v1.1.0 data file without dropping people, history, or the current roster
* `src/update-core.js` – compares versions and picks the win32-x64 zip from a GitHub release
* `src/updates.js` – downloads that zip and, after Install & restart, swaps the unzipped app folder
* `src/seed.js` – starting personnel, pools, statuses, last-weekend list, pins for the 01–08/12/2026 roster
* `src/index.html`, `src/styles.css`, `src/app.js` – user interface
* `test/test-generator.js`, `test/test-updates.js`, `test/test-roster-csv.js` – headless tests (the CSV tests use fictional names only)

## Automatic Windows builds (GitHub)

Every push to `main` runs `.github/workflows/release.yml` on a Windows runner: it installs, runs the tests, builds the
portable exe and the zip, and publishes GitHub release `v<version>` (the version in `package.json`) with both files.
If that release already exists, the workflow skips the publish and still succeeds.

To ship an update, bump version in package.json and push to main.

The running zip build then sees that release from **Check for updates** (and from the check it does when it starts).
