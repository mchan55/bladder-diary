# Bladder Diary

A small installable web app (PWA) for logging bladder diary events — voids, drinks, bed/wake times and notes/medications, plus body stats (weight, hips, waist, breath ketones, glucose) — to a Google Sheet with a few taps.

```
Phone (PWA on GitHub Pages)  --HTTPS POST-->  Apps Script web app (bound to your sheet)  -->  new row
```

The PWA never holds Google credentials. A short Google Apps Script, deployed from your own spreadsheet, receives each entry and writes it to the next empty row. A shared token stops anyone else who learns the URL from writing to the sheet.

## Sheet layout

The app writes to two tabs. Row 1 of each must contain these headers. The order doesn't matter, and matching ignores case, spaces and punctuation.

**Bladder Diary** tab:

| Date | Void (ml) | Urgency (1-3) | Drink | Vol (ml) | Bed/Wake? | Notes/Medications |
|------|-----------|---------------|-------|----------|-----------|-------------------|

**Stats** tab:

| Date | Weight | Hips | Waist | Ketosis | Glu | Notes |
|------|--------|------|-------|---------|-----|-------|

Hips and Waist are stored as decimal inches (30-1/8" is stored as 30.125).

**About the timestamp trigger:** Google's `onEdit` triggers fire only on edits made by a person. They don't fire when a script writes to the sheet. So the Apps Script writes the timestamp in the **Date** column itself, using the time you tapped Submit, or the time you picked. Your existing trigger still works for rows you type by hand.

## One-time setup

### 1. Add the script to the spreadsheet

1. Open the spreadsheet and go to **Extensions → Apps Script**.
2. Add a new script file (**+ → Script**, name it `Diary`) and paste in [`apps-script/Code.gs`](apps-script/Code.gs) from this repo. Leave your existing timestamp trigger code as it is. A project can define `doGet` and `doPost` only once, so check that your existing code does not already define them.
3. If a tab has a different name than `Bladder Diary` or `Stats`, change its `name` in `SHEETS` at the top of the file.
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
- **Stats:** each measurement starts as *not recorded*. Tap it to record it; it starts at the last value entered on this phone. Adjust with the wheel (tap the value) or the − / + buttons, or tap × to set it back to not recorded. Only recorded measurements are written.
  - Weight 100.0–200.0 lb (0.1 steps), Hips/Waist 20–40 in (1/8" steps), Ketosis 0.0–40.0 ppm breath (0.1 steps), Glucose 40–400 mg/dL.
- **Note:** a Bladder Diary row with only Notes/Medications filled in.
- **Notes** is optional on every tab. It goes to Notes/Medications on the diary tabs and Notes on the Stats tab.
- **Time:** defaults to now. Tap **Now** to set an earlier time when logging after the fact.
- **Recent:** shows the latest entries. **Undo** deletes that row from the sheet, but only if the row still matches what was written.
- **Offline:** entries are queued on the phone and sent when you're back online. A retry never creates a duplicate row.

## Updating the script

After changing `Code.gs`, paste the new version into the Apps Script editor, then use **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**. The URL and token stay the same. The app refuses to send Stats entries until the deployed script supports the Stats tab, so they can't land in the wrong tab.

## Hosting

The app is plain static files with no build step, served by GitHub Pages from the `main` branch root. After changing app files, bump `VERSION` in `sw.js` so installed copies pick up the update.
