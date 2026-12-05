## Regimental Duty Roster v1.3.2

If you already run the **v1.3.1 zip**, use **Check for updates**, then **Install & restart**. That is the first build whose updater copies the new files and opens the app again. It installs `RegimentalDutyRoster-1.3.2-win32-x64.zip`.

If you are still on v1.3.0 or earlier, unzip v1.3.2 by hand once. Those versions close without replacing the folder.

**Download:**

- `RegimentalDutyRoster-1.3.2-win32-x64.zip` – unzip over your current folder, or into a new folder, and double-click `Regimental Duty Roster.exe`. This is the file later updates install.
- `RegimentalDutyRoster-1.3.2-portable.exe` – single file. It does not replace itself.

The app is not code-signed, so Windows may show **"Windows protected your PC"**: click **More info → Run anyway** (only the first time).

Your roster file in `%APPDATA%` is not changed by the update.

### Import and export a worked roster

**Import roster** is in the header and on Previous rosters. The CSV must start with exactly:

```
date,post,service_no,rank,name
```

Dates are `YYYY-MM-DD`. Posts are Moran Gate, Moran Admin Block, CSOC, DC/CCTV or Forensic. Gate, Admin and DC are accepted. Capital letters and extra spaces are ignored.

The preview shows the date range, the days, and anyone who is not already in personnel. A person matches an existing record by service number first, then by rank and name. You can add the new people as Available with a blank department. Their rank is taken from the file. CSOC and DC/CCTV are ticked when the file shows them on that post, and any other post they stood is ticked too. You can edit them later.

Saving stores the file as a previous roster. If those dates were already saved or generated, you are asked before they are replaced. Rule breaches in the file (such as a 24-hour duty followed by any duty the next day) are listed, and the roster is still imported. Those dates then count for the 24-hour rest day, for who was on duty last weekend (Fri–Sun of the latest weekend in the file), and for the 14-day fairness balance.

**Generate next roster** starts the day after the last saved or imported duty.

**Export roster to CSV** writes the same columns. **Export grid** is still the one-row-per-day sheet.

To ship an update, bump version in package.json and push to main.
