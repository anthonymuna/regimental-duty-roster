## Regimental Duty Roster v1.1.0

**Download one of these (Assets below):**

- `RegimentalDutyRoster-1.1.0-portable.exe` – single file, just double-click. Takes 5–10 s to open because it unpacks itself.
- `RegimentalDutyRoster-1.1.0-win32-x64.zip` – opens faster. Unzip to a folder (e.g. `C:\DutyRoster`) and double-click `Regimental Duty Roster.exe`.

The app is not code-signed, so Windows may show **"Windows protected your PC"**: click **More info → Run anyway** (only the first time).

### Rules in this version

- **24-hour duties.** Moran Gate, Moran Admin Block, CSOC and DC/CCTV run for 24 hours. Anyone on one of these on day D is off every post on day D+1. This includes the previous day stored in history.
- **Forensic is a day duty**, not 24-hour, and still has no Saturday or Sunday. A person on Forensic on day D may do Moran Gate or Moran Admin Block on day D+1.
- Nobody is allocated to two posts on the same day.
- If a slot cannot be filled without breaking a rule, it is left empty and flagged. The allocator does not break the rule to fill it.

Unchanged: CSOC pool is Muna, Mwakio, Sang, Odep, Mwangi and SSgt Omondi (Omondi CSOC only). DC/CCTV pool is Murimi, Miano, Njogu, Bakari and SSgt Kalawa. Gate prefers 2 sergeants + 1 corporal. Admin Block prefers a sergeant. Weekend off is Friday–Sunday. Leave, pass, sick off and off are respected. Duties stay balanced within each rank group.

Data is saved to `%APPDATA%\Regimental Duty Roster\roster-data.json`.
