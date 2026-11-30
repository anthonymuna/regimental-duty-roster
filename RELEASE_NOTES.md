## Regimental Duty Roster v1.2.0

**Download one of these (Assets below):**

- `RegimentalDutyRoster-1.2.0-win32-x64.zip` – unzip to a folder (e.g. `C:\DutyRoster`) and double-click `Regimental Duty Roster.exe`. This is the build that updates itself from v1.2.0 onward.
- `RegimentalDutyRoster-1.2.0-portable.exe` – single file. It does not replace itself; use the zip if you want later updates in place.

The app is not code-signed, so Windows may show **"Windows protected your PC"**: click **More info → Run anyway** (only the first time).

**v1.1.0 has no updater.** Install this zip by hand once. After that, the header shows the version and **Check for updates**. The app also checks on launch against `https://api.github.com/repos/anthonymuna/regimental-duty-roster/releases/latest`. If a newer release exists it downloads the win32-x64 zip, and **Install & restart** swaps the program folder and starts the new copy. Your roster file in `%APPDATA%` is not changed. If you are offline, or the release cannot be read, the status is **could not check for updates**.

To ship an update, bump version in package.json and push to main.

### Also in this version

- **Previous rosters.** Every generated or saved roster is kept with its dates. Saving a new one does not remove older ones. Open Previous rosters for a read-only table, duty counts, print and CSV.
- **Last weekend.** The generate screen lists everyone. Ticks start from who was on duty Fri–Sun in saved history and can be edited. Ticked people get Fri–Sun off where staffing allows. A warning names anyone ticked who still has to work a weekend day.
- **Even duties.** Eligible people are kept to the same total in the period (a difference of one when the slots do not divide evenly). The previous 14 days count toward that balance, and each person is steered toward the post they have done least. A duty-count table sits under the roster.
- **Department.** Optional field on each person (free text, with departments you have already used). Each day the roster tries to put at least one person from every department on Moran Gate or Moran Admin Block. If that is impossible, the day is flagged with the department's name. Existing data is kept; a missing department stays blank.
- Hard rules are unchanged: 24-hour Gate, Admin, CSOC and DC (no duty the next day, including history); Forensic is a day duty and may be followed by Gate or Admin; nobody on two posts the same day; CSOC and DC pools; Gate prefers 2 sergeants and 1 corporal; Admin prefers a sergeant; no Forensic on Saturday or Sunday; leave, pass, sick off and off are excluded.

Data is saved to `%APPDATA%\Regimental Duty Roster\roster-data.json`.
