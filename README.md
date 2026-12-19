# Bladder Diary

A small installable web app (PWA) for logging bladder diary events — voids, drinks, bed/wake times and notes/medications — to a Google Sheet with a few taps.

```
Phone (PWA on GitHub Pages)  --HTTPS POST-->  Apps Script web app (bound to your sheet)  -->  new row
```

The PWA never holds Google credentials. A short Google Apps Script, deployed from your own spreadsheet, receives each entry and writes it to the next empty row. A shared token stops anyone else who learns the URL from writing to the sheet.

## Sheet layout

Row 1 must contain these headers. The order doesn't matter, and matching ignores case, spaces and punctuation:

| Date | Void (ml) | Urgency (1-3) | Drink | Vol (ml) | Bed/Wake? | Notes/Medications |
|------|-----------|---------------|-------|----------|-----------|-------------------|

**About the timestamp trigger:** Google's `onEdit` triggers fire only on edits made by a person. They don't fire when a script writes to the sheet. So the Apps Script writes the timestamp in the **Date** column itself, using the time you tapped Submit, or the time you picked. Your existing trigger still works for rows you type by hand.

## One-time setup

### 1. Add the script to the spreadsheet

1. Open the spreadsheet and go to **Extensions → Apps Script**.
2. Add a new script file (**+ → Script**, name it `Diary`) and paste in [`apps-script/Code.gs`](apps-script/Code.gs) from this repo. Leave your existing timestamp trigger code as it is. A project can define `doGet` and `doPost` only once, so check that your existing code does not already define them.
3. The script writes to the tab named `Bladder Diary`. If your tab has a different name, change `SHEET_NAME` at the top of the file.
4. Click **Save**.

### 2. Set the token

1. In the Apps Script editor, go to **Project Settings (⚙) → Script Properties → Add script property**.
2. Property: `TOKEN`. Value: any long random string, for example from a password generator. Save it.

### 3. Deploy as a web app

1. Go to **Deploy → New deployment**, then the gear icon → **Web app**.
2. **Execute as:** *Me*. **Who has access:** *Anyone*.
   - "Anyone" is required because the PWA calls the script without a Google sign-in. Every request is still checked against the token.
3. Click **Deploy** and authorize when prompted. Google warns "unverified app" because this is your own script: choose **Advanced → Go to (project) (unsafe)**.
4. Copy the **Web app URL**. It ends in `/exec`.

> When you change the script later, use **Deploy → Manage deployments → Edit → Version: New version**. This keeps the same URL. **New deployment** creates a new URL.

### 4. Configure the app

1. Open the GitHub Pages URL on your phone.
2. The Settings dialog opens on first launch. Paste the Web app URL and the token, then tap **Test connection**. It should report the tab name and the last data row. Tap **Save**.
3. Install it:
   - **iPhone (Safari):** Share → **Add to Home Screen**.
   - **Android (Chrome):** menu → **Install app**.

The URL and token are stored only in that browser's local storage, not in this repo.

## Using it

- **Void:** tap a volume (50–500 ml, 25 ml steps), optionally an urgency (1–3), then **Submit**.
- **Drink:** choose Coffee w/ cream, Water or Other beverage (you can name it), then a volume preset (50–500 ml) or type an amount, then **Submit**.
- **Bed/Wake:** tap Bed or Wake, then **Submit**.
- **Note:** a row with only Notes/Medications filled in.
- **Notes/Medications** is optional on every tab.
- **Time:** defaults to now. Tap **Now** to set an earlier time when logging after the fact.
- **Recent:** shows the latest entries. **Undo** deletes that row from the sheet, but only if the row still matches what was written.
- **Offline:** entries are queued on the phone and sent when you're back online. A retry never creates a duplicate row.

## Hosting

The app is plain static files with no build step, served by GitHub Pages from the `main` branch root. After changing app files, bump `VERSION` in `sw.js` so installed copies pick up the update.
