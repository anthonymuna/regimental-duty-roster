## Regimental Duty Roster v1.3.1

**Install this zip by hand.** v1.2.0 and v1.3.0 cannot install it for you.

**Download:**

- `RegimentalDutyRoster-1.3.1-win32-x64.zip` – unzip over your current folder, or into a new folder, and double-click `Regimental Duty Roster.exe`. This is the file later updates install.
- `RegimentalDutyRoster-1.3.1-portable.exe` – single file. It does not replace itself.

The app is not code-signed, so Windows may show **"Windows protected your PC"**: click **More info → Run anyway** (only the first time).

### Why the v1.3.0 updater cannot install this

On v1.3.0, Install & restart started the copy-and-relaunch script as a child of the app. Quitting then killed that script before it copied any files and before it started the new copy. Reopening the app still showed v1.2.0. The same helper is in v1.3.0, so it still will not replace the folder with v1.3.1. Unzip v1.3.1 yourself once.

### What v1.3.1 fixes

The helper is started with WMI, outside the app, and the app quits only after that process exists. The script waits until this process is gone and the exe is not locked, then copies the new folder (retrying) and relaunches with `start "" "<exe>"`. If the copy fails, it starts the existing app again. Each step is appended to `%APPDATA%\Regimental Duty Roster\update.log`. The next launch shows **Last update: success** or **Last update: failed (see log)**.

Your roster file in `%APPDATA%` is not changed.

To ship an update, bump version in package.json and push to main.
