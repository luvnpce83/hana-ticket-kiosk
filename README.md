# Hana Food Pantry ticket kiosk

A single web page that hands out numbered tickets. People scan their food bank card and a ticket prints; each card gets one number per day.

Open it at the GitHub Pages address for this repository. Staff settings: tap the top-left corner 5 times or press Ctrl+Shift+A. Change the staff PIN on each device the first time you use it.

Without a Google Sheet set, nothing is sent anywhere: the day's list stays only in the browser on the kiosk device, and older days are deleted automatically.

## Getting the day's list into Oasis

Three parts work together:

1. **Google Sheet** (`apps-script/Code.gs`). The kiosk copies each ticket (date, number, time, card number, Oasis case number; no names) to a tab for the year (for example `2026`). Everyone who got a ticket with a card is uploaded; to leave someone out, delete their row before uploading.
2. **Kiosk**. In staff settings, under "Google Sheet (for Oasis)", enter the sheet's web app URL and key, press Test connection, then Save settings. The footer shows whether every ticket reached the sheet; tickets that could not be sent are retried every 30 seconds.
3. **Oasis extension** (`oasis-extension/`). A Chrome extension for lafb.oasisinsight.net. After the distribution, open Oasis, press **Load today**, and **Upload**. For each of the day's rows with a case number it opens Barcode Mode, adds TEFAP and CFF, confirms, checks that the case's "Date of Last Assistance" is now today, and writes the time into the sheet's Uploaded column. It can be stopped and started again; rows already uploaded are skipped.

People without a card, and new sign-ups, are not uploaded: handle them on the tablet during the distribution as usual (search, Missing ID Card, new case and ROI).

### Setting up the sheet (once)

Step-by-step page with a copy button for the script: `setup.html` on the GitHub Pages site.

1. Make a new Google Sheet, then Extensions > Apps Script.
2. Paste `apps-script/Code.gs`, change `KEY` to a word of your own, save.
3. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone. Deploy, allow access, copy the web app URL.
4. Put the URL and key into the kiosk's staff settings and into the extension's settings.

### Installing the extension on the Chromebook

1. Download this repository as a ZIP and unzip it into Downloads.
2. Open `chrome://extensions`, turn on Developer mode, Load unpacked, pick the `oasis-extension` folder.
3. Open Oasis. A small "Pantry → Oasis" box appears at the bottom right. Open its settings and enter the URL and key.
