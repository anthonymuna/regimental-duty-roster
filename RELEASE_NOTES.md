## Regimental Duty Roster v1.3.0

**Download one of these (Assets below):**

- `RegimentalDutyRoster-1.3.0-win32-x64.zip` – unzip to a folder (e.g. `C:\DutyRoster`) and double-click `Regimental Duty Roster.exe`. This is the file the in-app updater installs.
- `RegimentalDutyRoster-1.3.0-portable.exe` – single file. It does not replace itself.

The app is not code-signed, so Windows may show **"Windows protected your PC"**: click **More info → Run anyway** (only the first time).

If you already run the v1.2.0 zip, **Check for updates** (also run at launch) reads `https://api.github.com/repos/anthonymuna/regimental-duty-roster/releases/latest` and downloads `RegimentalDutyRoster-1.3.0-win32-x64.zip`. **Install & restart** replaces the program folder only. Your roster file in `%APPDATA%` is not changed.

To ship an update, bump version in package.json and push to main.

### Department round-robin

Each day the roster fills Moran Gate (2 sergeants and 1 corporal), Moran Admin Block (a sergeant), CSOC, DC/CCTV, and Forensic on weekdays by taking one person from each department in turn. The department that goes first changes every day. A department gets a second person only after every department with someone eligible already has one. Within a department, the person with the fewest duties in this period and the previous 14 days is chosen, then the person who has done that post least.

People with no department are treated as **Unassigned** and used only after the named departments. The roster lists those people in a warning. Each day the summary shows which departments are represented. It warns when a department had someone available but nobody on duty, and when a department got two people while another eligible department had none.

Hard rules are unchanged: 24-hour Gate, Admin, CSOC and DC mean no duty the next day; Forensic may be followed by Gate or Admin; nobody holds two posts the same day; CSOC and DC pools stay as set on each person; leave, pass, sick off and off are excluded; people ticked for last weekend get Friday–Sunday off where staffing allows; duty totals stay as even as those rules allow.

Data is saved to `%APPDATA%\Regimental Duty Roster\roster-data.json`.
