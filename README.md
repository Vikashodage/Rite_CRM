# Rite CRM

Internal CRM for a field sales team selling to restaurants, hotels, lodges, cafes, gyms, salons and spas. Salespeople log the businesses they visit, what was said, and when to come back or call. The home screen shows what's overdue, due today and due tomorrow, with a call button on every row.

Works in any phone browser and can be added to the home screen like an app. One small Node.js server and one SQLite database file. No monthly software licence.

## What it does

**For each lead (business)**
- Business name; type (Restaurant, Hotel, Lodge, Cafe, Gym, Salon, Spa, or Other with the type typed in); number of outlets
- Stage: In follow-up → Quotation sent → Closing (negotiating the final terms) → Setup (deal agreed, setup still to do) → Converted (set up and running), or Not interested. A new lead starts In follow-up. (Before December 2026 there were two first stages, Visited and Interested; they are now one. Also in December 2026 the stage called Converted was renamed Setup, and Onboarded was renamed Converted. Old history notes and activity-log lines keep the names they were written with.)
- Amount in rupees: the quotation amount when a quotation is sent, the agreed amount at Setup, and the final amount at Converted (filled in from the agreed one). The form reads the number back ("₹4,50,000: 4.5 lakh") so an extra zero is easy to catch. Every change of price is kept in the history.
- A reason when a lead says no: Price too high, Using another provider, Happy with manual / register, Too small, Not needed now, Owner not interested, No response, or typed in. Reviving the lead clears it.
- Place: city, main area (Powai, Thane, Mulund…), sub-area or road, shop number or landmark, and an optional GPS pin
- Owner, manager and staff: name and mobile for each, plus a business number (shop or office phone) for when nobody gives a personal number. At least one number is required.
- The new-lead form asks only for what's needed on the spot: the shop (name, type, main area, road), the **person you met** (Owner, Manager or Staff, their name and mobile), demo, what they said, what they are (Ready to buy, Interested, Still deciding, Maybe later or Not interested) and the next follow-up. There is no stage to pick: every new lead starts **In follow-up** ("What to do next" says what they asked for), and Not interested closes it. Other stages are moved to from the lead page. Other numbers sit under **Add another number**; outlets, shop number, map pin and "it was a phone call" under **More details**.
- The visit/call form opens with what we know so far: the last visit or call (date, and who logged it), the person and their number, what they said last time, and the follow-up that was planned (in red when it is late). Then it fills in today's date (**Change** to pick another) and the person met last time; the label reads **Whom you called** for a phone call. Names are not typed again: the one saved on the lead for Owner, Manager or Staff goes into the history. A routine follow-up is: what they said, what they are, next follow-up, Save.
- Full history: every visit and call with date, who you met, whether a demo was given (Demo done / Demo not done: required on the first visit, when the lead is added; optional after that and for calls; once a demo is done the question no longer shows, and the visit form says when it was given), what they said, and the next follow-up
- Tap to call (opens the phone dialer) or WhatsApp any mobile; landlines get a call button only. Every row in the lists has a WhatsApp button beside the call button. "Directions" opens Google Maps.

**Hot, Warm, Cold: what the customer said**
- Every visit or call on a lead In follow-up, Quotation sent or Closing asks one tap, **They are**: **Ready to buy**, **Interested**, **Still deciding** (comparing, evaluating, not decided yet), **Maybe later** or **Not interested**. Nothing to type. Each answer picks a follow-up date to start from: tomorrow, in 3 days, in a week, in a month. Not interested closes the lead (the reason is still required). The note "What did they say?" stays required too.
- The answer gives the lead a badge that cools with time. Ready to buy is **Hot** for 7 days, then Warm for 21 days, then Cold. Interested and Still deciding are **Warm** for 21 days, then Cold. Maybe later is **Cold**. A new answer restarts the clock. The badge shows only on In follow-up, Quotation sent and Closing.
- Leads saved before December 2026 show **Not rated** until their next visit or call. Nothing is guessed from the stage.
- Every open lead needs a next follow-up, and the badge sets how far away it can be: Hot within 7 days (Tomorrow is suggested), Warm within 21 days (In 3 days is suggested), Cold any date (In a month is suggested). A date past that is refused with the reason, for example "A Hot lead needs a follow-up by Sun, 13 Dec. Pick a nearer date, or choose Interested."
- The same on **Change date**: pushing a Hot lead's date past its week asks to change the answer to Interested, Still deciding or Maybe later, and the history says so ("Follow-up moved from 11 Dec to 28 Dec. Now Interested").
- List rows show a Hot, Warm or Cold tag beside the shop name ("Hot: last day" on its last Hot day). The lead page says what was said and when ("Warm until 2 Jan: said Interested on 13 Dec. Was Hot until …"). Each answer is kept in the history ("They are: Ready to buy").
- Home, Plan and Overdue list Setup first, then Hot, then Warm, then the rest. The Leads screen filters by Hot, Warm, Cold or Not rated and sorts by **Hottest first**.

**Setup**
- Moving a lead to Setup needs the agreed amount and a **setup date and time**. That is its next step: the date stamp says Setup, and the follow-up section is called "Setup date and time".
- **Change setup date** moves it, with the reason kept in the history. Setups show under Today, Tomorrow and on Plan. A missed setup goes to the top of Overdue. A Setup lead with no date (from before this rule) is listed first under No next step.
- Moving on to Converted needs only the final amount. A follow-up such as Collect payment is optional.
- Won, in the pipeline and in Reports, means Setup or Converted.

**Cities and areas**
- The admin keeps the list of cities (Mumbai, Pune…) on **Team → Cities**. Every place a city is chosen, it is picked from this list, so nobody can misspell one. A city where an active salesperson works can't be taken off the list until they are given another city. An existing install starts with the cities already in use.
- The admin sets each salesperson's city when adding them. Every lead they add goes under that city; they never type it.
- The main area carries over from the salesperson's last lead, because people work one area at a time. They change it when they move.
- Area names are suggested as you type and spelling is matched to what's already saved ("powai" becomes "Powai"), so lists and filters group correctly. A salesperson sees area names from their own city only, never other people's leads.

**Follow-ups**
- Each visit or call sets the next follow-up: later today, tomorrow, in 2 days, in 3 days, in a week, in 15 days, in a month, **Pick a date** (the only time a date box shows), or no follow-up (only for Converted and Not interested); a time on the hour (9 am to 9 pm), **11 am unless changed**, or any time; visit or call; and what to do next: one tap on a choice that fits the stage the lead will be at, or typed. In follow-up: Give demo, Meet the owner, Send quotation, Revisit. Quotation sent: Follow up on quotation, Revise quotation, Meet the owner, Give demo, Close the deal. Closing: Close the deal, Revise quotation, Meet the owner, Collect advance. Setup: Setup, Collect payment, Train the staff. Converted: Collect payment, Check how it's going, Ask for a referral. Not interested: Try again later. Give demo goes once a demo is done. A second tap clears the choice, and a choice that no longer fits the stage is cleared; typed words stay. Left empty, Home and Plan show the customer's last comment instead. For later today only the hours still ahead can be picked.
- Home screen: only what needs doing. Today's visits, calls and new shops in one line, then overdue, today (sorted by time) and tomorrow. Leads that lost touch and leads with no next step are folded to one line each with a count; tap to open. Each row is three lines: the shop, what to do next, then the stage and place. Days in a stage show on the lead page, and on a row only when the lead is stuck (14 days or more).
- The admin picks whose leads to see (whole team or one salesperson) from the box in the top bar on Home, Leads, Plan and Reports. Salespeople don't have it. **Team today** (visits, calls, new, due and overdue per person) is at the top of the Team tab; tapping a name shows Home as they see it. Under it, every part of Team uses one row style: **People** (tap a person to change their name, city, mobile, PIN or password, move their leads, deactivate them or change their access; **Add a salesperson** is the last row) and **Settings and tools** (Cities, Reports, Import from Excel, Activity log, Deleted leads, Backups).
- The admin's name: change it on **Team → People → (you)** or **My account → Your name**, so the team and the history show your name instead of "Admin". Renaming is kept in the activity log.
- Overdue: tapping an overdue lead (on Home or Plan) opens the form to write what happened, with what was due shown at the top. Saving it goes into the history and sets the next follow-up. "Not done yet? Change the date" moves the date without logging a visit.
- Lost touch: a lead In follow-up, Quotation sent or Closing whose follow-up was due more than 30 days ago is listed under **Lost touch** instead of Overdue (and leaves the overdue count on the app icon). **Mark dropped** moves it to Not interested with the reason "No response" and a note of how long it waited, after a confirmation. (Lost touch is about the date being missed; Cold is about what the customer said.) Setup leads are never listed here.
- No next step: open leads with no follow-up date, which can only be leads saved before follow-ups were required (Setup leads first, then the oldest; five shown, with a link to all of them). Tapping one opens **Set follow-up** on its page.
- **Pipeline**, folded at the top of the Leads screen: **In follow-up**, **Quotation sent**, **Closing**, **Won** (Setup, Converted) and **Dropped** (Not interested), adding up to all leads. Each shows the rupee value of its quotations and opens the list of those leads. Under it, how many leads moved to each stage this week and "Why they said no" with a count per reason.
- Leads screen: a search box and one row of **All, Hot, Warm, Cold** with counts. Typing two letters or more drops down up to six matching leads (shops whose name starts with what you typed first); tap one to open it, or press Enter / **See all** to filter the list. Everything else is behind one **Filter** button, whose badge counts what is set: the stage groups with their counts, Not rated yet, city (admin), area, and sort (recent, hottest first, by follow-up date, most outlets, highest quotation, longest in stage, A–Z, newest). What is set shows as chips under the badges, each with × to remove it, plus **Clear all**. Follow-up dates are planned on **Plan**, not here (a link from Home that lists leads with no follow-up still works and shows as a chip).

**Tracking stages**
- Every lead shows its stage as a coloured label; the lead page also says how long it has been there ("Quotation sent, for 17 days"). Leads stuck 14 days or more in an open stage are flagged in red, in the lists too.
- The lead page shows a bar across the five forward stages, filled up to where the lead is, with a "Move to (next stage)" button and "Other stage" for jumps or going back.
- Moving a stage needs a short note on why. The history shows each move as "from → to" with the note, so you can see how a deal progressed. The stage can't be changed from Edit, so no move goes unrecorded.
- Logging a visit or call can also set the stage. Converted and Not interested clear the follow-up. Moving to Setup asks for the setup date and time. Other moves keep the follow-up, or ask for one if the lead has none.
- Plan screen: a 14-day strip with a count per day; tap a day to see that day's list
- Change the date without logging a visit ("shop was closed"); the change is kept in history
- Typing in old records: a visit or call can be given any date in the last 3 years. One dated before the lead's last visit or call goes into the history on its date and changes nothing else: the stage, next follow-up and quotation stay as the newer visit left them (the form says so and hides those parts). Enter old visits oldest first if you want each one to set the stage.
- On **New lead**, the admin also gets **Date of this visit**. Pick an old date and the lead counts as added on that day (in Reports too), with that visit as its first. A salesperson's new lead is always dated the day it is saved.

**Logging in**
- Salespeople log in with their mobile number and a 6-digit PIN. The admin sets the PIN when adding them (one is suggested) and can send the login details on WhatsApp in one tap. Salespeople can change their PIN from the Me page.
- Easy-to-guess PINs are refused: 123456, 111111, patterns like 121212 or 123123, and the last digits of their own mobile number.
- The admin can log in the same way. After logging in with the username and password, the app offers **Log in with your mobile and a PIN**: type your mobile number and a PIN twice, and from then on log in like the team. It is optional ("Later"), the admin sets it alone (nobody else can set or see an admin's PIN), and the username and password keep working, so a forgotten or locked PIN never locks the admin out. Change or turn it off under **My account → Mobile and PIN login**; that needs the current password. Another admin changing your mobile number on Team turns your PIN login off.
- Five wrong PINs lock that account for 15 minutes. Each lock in a row lasts twice as long (30 minutes, 1 hour, 2 hours … up to a day), so slow guessing gets nowhere. Wrong current PINs on Change PIN count too. The admin sees "Locked" on the Team page, and setting a new PIN unlocks it straight away. A salesperson who is already logged in isn't affected by a lock.
- The admin logs in with a username and password of at least 12 characters, because an admin account can see every lead. "Admin? Log in with username and password" is under the login button.
- Wrong logins are also limited per device and per account across devices, including guesses sent all at once.
- People stay logged in. The 30 days count from the last time the app was used, not from the login, so anyone who opens it at least once a month never has to log in again. Change it with `SESSION_DAYS` (say 60). Changing your own PIN or password signs out your other phones; the admin resetting it, or deactivating someone, signs them out everywhere. Redeploys don't log anyone out: logins are kept in the database. Moving the app to a new web address does: phones keep the login per address, so everyone logs in once on the new one.
- No SMS or OTP service is needed, so there is nothing to register and no cost per login.

**Reports**
- **Team → Reports** (salespeople: **Me → My report**) for this week, this month, last month, the last 3 months or any dates.
- Totals for visits, calls, new leads, deals won (count and ₹) and open quotations today, then a day-by-day chart of visits and calls (weekly over two months), with a table view.
- Demos: how many were given, and of the leads visited or called in those dates, the share won (Setup or Converted today) with a demo against without one.
- Per salesperson: visits, calls, days worked, visits per day worked, new leads, quotations sent, demos given, wins, won ₹ and open ₹. The download also has leads won after their demo, Hot, Warm, Cold and Not rated now, follow-ups on time, late and not done, and setups scheduled and done. Tap a name to see only theirs; download the table for Excel.
- Hot, Warm, Cold today per salesperson. Of the leads that said Ready to buy in those dates, how many reached Setup or Converted within the week. Leads that said Ready to buy 3 times or more and still aren't won: worth asking what is holding them back.
- Follow-ups on time: of the follow-ups due in those dates, how many were done on time (a visit or call on or before the day), late (after it, or the date was moved once the day had passed) and not done yet. Per salesperson and per badge the lead had on the day (Setup, Hot, Warm, Cold, Not rated). Moving a date before it is due doesn't count against anyone.
- Setups: how many leads moved to Setup, how many setups were done (moved to Converted), the average days from Setup to Converted, and setups whose date was moved twice or more.
- How far the leads added in those dates got (Quotation sent, Closing, Setup, Converted, Not interested), and why leads said no.
- Visits, calls and new leads count for whoever logged them. Stage moves, wins and money count for the lead's salesperson.

**Import from Excel**
- **Team → Import from Excel** takes an .xlsx or .csv file (old .xls: save it as .xlsx first). The first sheet is read; a title row above the headings is fine.
- The app guesses which column is which (Shop Name, Mobile No., Next Visit, Remarks, Executive and so on). You can change any of them before anything is saved.
- Stage words in your sheet ("Quotation", "Won", "Setup pending") and salesperson names ("Ravi") are matched for you, and you can change each match. Rows without a salesperson go to the person you choose.
- Before importing you see how many rows are ready, which are already in the app (same phone number, or same name in the same area), and which have problems (no business name, no phone number). Those rows are skipped.
- A Hot / Warm / Cold column (or those words in the stage column) sets what the customer said: Hot is Ready to buy, Warm is Interested, Cold is Maybe later (Still deciding, Evaluating or Undecided count as Still deciding), counted from the sheet's last-contact date. Other words are left empty, with a warning on that row.
- Dates are read day first (05/12/2026 is 5 December), unless the column is clearly month first. Amounts like "1.5 L", "45k" and "Rs. 60,000/-" are understood. Comments are kept on each lead.
- "Undo this import" takes the imported leads back out, except ones someone has already visited, called, edited or moved.
- Imported leads don't count as new leads in Reports. Download a blank template from the Import page.

**Reminders on the phone**
- Each person turns them on once per phone: **Me → Reminders on this phone → Turn on reminders**, then Allow. "Send a test" checks it works.
- At 9 am (`REMINDER_TIME`): "Today: 4 follow-ups (1 hot, 1 warm), 1 overdue" with the first few shop names, setups and Hot leads first. Sent only if something is due. Leads that lost touch are left out. The admin gets the team's numbers per salesperson.
- 15 minutes before a follow-up with a time: "Call at 4:30 pm: Sharma Sweets" with the note. Tapping it opens that lead. If the time is changed, the reminder follows the new time. Several follow-ups at the same time (11 am is the form's default) come as one message, "4 follow-ups at 11 am", naming the first three with setups and Hot first.
- They arrive with the app closed. Nothing is sent twice, even if the server restarts. Deactivated people get none.
- Android: Chrome. iPhone: only from the app added to the home screen, on iOS 16.4 or later; the Me page explains how. Needs the app on HTTPS.
- Uses the phones' own push services (Google, Apple, Mozilla, Microsoft) with the open Web Push standard. No account, no fee, no SMS. Messages are encrypted for each phone, so the push service can't read them.
- Logging out turns reminders off on that phone, so the next person to use it doesn't get yours.

**Working without signal**
- Once the app is opened on a phone with signal, it opens again without signal, with the last copy of each page that was opened: home, lists, the plan and lead pages. The leads due today, tomorrow and overdue are copied in the background each time the home page loads.
- Without signal, new leads, visits and calls, stage moves and follow-up date changes are kept on the phone and sent in order when signal returns. A bar at the top says "No signal", how old the shown copy is, and how many saves are waiting. **Waiting to send** lists them; a lead's page lists the ones for that lead.
- Each save carries a one-time key, so a save that reached the server before the signal dropped is never added twice when it is sent again.
- Each save also carries the day it was made, so a visit logged in a basement yesterday counts as yesterday's visit, and its follow-up date is checked against yesterday. Up to 7 days back.
- If the server refuses a waiting save (for example, the admin moved the lead to that stage meanwhile), the bar turns red and says why. Fix it on the lead, then discard the waiting one.
- Editing lead details, team changes and admin pages need signal.
- Logging out deletes the copy on the phone. If saves are still waiting, the app asks first. Logging out without signal is refused, because the server can't end the login.
- This needs the app on HTTPS (the Railway address is). It doesn't work in the preview page, which has a switch to pretend there's no signal instead.

**Deleted leads and the activity log**
- Deleting a lead (admin only) moves it to **Team → Deleted leads** with its whole visit history. Restore puts it back exactly as it was; "Delete for good" removes it.
- **Team → Activity log** records what a lead's history doesn't: edits with the old and new value (a changed phone number shows both), stage moves, reassignments, deletes and restores, team changes (new people, PIN resets, deactivations), logins and locked accounts, and spreadsheet or backup downloads. Filter by person or kind. PINs and passwords are never recorded.
- Each lead page shows the admin its own list of changes.

**Access**
- The admin creates accounts. Salespeople see only their own leads; the admin sees everyone's and can filter by person.
- Admin can set or change a salesperson's city, reassign one lead or all of someone's leads, change a salesperson's mobile number, deactivate an account (signs them out at once), reset PINs and passwords, delete leads, download the leads, and download a full backup.
- Salespeople cannot delete leads, export data, or see who else has which shop. If they enter a number that another salesperson already has, they get a warning without any details.

**Downloading the leads (admin)**
- **My account → Download leads** gives an **Excel file (.xlsx)** or a **CSV**.
- The Excel file has two sheets: *Leads* (every field, one row per lead) and *Visits and calls* (every visit and call, with who met whom, whether a demo was given, what the customer said, and the comment). The leads sheet has Hot / Warm / Cold, Customer said and Said on. Dates are real dates, so they sort and filter; amounts are numbers; phone numbers keep every digit. The heading row is bold, stays in view, and has filter buttons.
- CSV has the leads sheet only, for software that doesn't read .xlsx.
- Both follow the "Showing" picker: whole team, or one salesperson. Each download is written to the activity log, with whose leads it held.

**Small things that matter in the field**
- Unsaved form text survives the app being closed or the phone locking.
- Numbers typed as `098220 11111`, `+91 98220 11111` or `9822011111` are all recognised as the same number.
- If there's no signal, field saves wait on the phone (above); other saves fail with a clear message and nothing typed is lost.

## Run it on your computer

Needs Node.js 22 or newer.

```bash
npm install
```

```bash
ADMIN_PASSWORD='a-long-password-of-your-own' npm start
```

The password must be at least 12 characters. Leave `ADMIN_PASSWORD` out and one is generated and printed once in the log.

Open http://localhost:3000, tap "Admin? Log in with username and password", and log in as `admin` with that password. Add your salespeople from the **Team** tab: name, mobile number, city and PIN.

### How the admin logs in

Nothing is written into the code. The first time the app starts with an empty database, it makes one admin account from the server's settings:
- username from `ADMIN_USERNAME` (default `admin`), name from `ADMIN_NAME` (default `Admin`);
- password from `ADMIN_PASSWORD`: at least 12 characters and your own (the example passwords are refused). Leave it out and a random one is printed once in the server log.

After that the database is the only place the password lives (as a scrypt hash). Changing `ADMIN_PASSWORD` later does nothing. Change the password from **My account → Change password**. To add a second admin, add a person on **Team** with access *Admin*; admins can reset each other's passwords.

For everyday use the admin can add a mobile number and PIN (offered right after a password login, or **My account → Mobile and PIN login**) and log in like the team. The password stays as the way back in.

### Forgot the admin password

Set `ADMIN_RESET_PASSWORD` to a new password (12+ characters) in the server settings and restart. On start the app gives that password to the admin named by `ADMIN_USERNAME` (default `admin`), switches the account back on if it was off, signs it out on every phone, and writes it to the activity log. The log line says what happened. Log in, then delete `ADMIN_RESET_PASSWORD`. Each value works once: leaving it set does not undo a password you change afterwards. Anyone who can change the server's settings can do this, so keep the hosting account itself locked down (strong password and two-step login).

To try it with demo data first (on an empty database):

```bash
npm run seed
```

Demo logins: admin `admin` / `admin-demo-1`; Ravi (Mumbai) mobile `9822000001`, PIN `482913`; Priya (Pune) mobile `9822000002`, PIN `731846`. The sample businesses are in `demo/sample-data.js`. Delete the `data/` folder to start fresh.

Upgrading from the first version: the database upgrades itself on start and keeps every lead and visit. Existing salespeople have no city until you set one on the **Team** tab; until then they type the city themselves.

## Put it online for the team

The team's phones need to reach it over HTTPS (also required for the GPS button). Any host that runs Node.js or Docker and gives you a **persistent disk** works. Without a persistent disk you lose all data on every redeploy.

Example with Railway:
1. Create a project from this GitHub repo. It builds from the `Dockerfile`. Pick the region closest to the team (for India: Southeast Asia, Singapore). Under the service's **Settings**, set the health check path to `/api/health` and restart on failure (`railway.json` has the same settings, for projects that read it).
2. Add a volume mounted at `/data`. Everything lives there: the database, nightly backups, `pin-key.secret` and `push-keys.json`.
3. Set variables: `DB_FILE=/data/rite-crm.db`, `NODE_ENV=production`, `APP_TIMEZONE=Asia/Kolkata`. Either set `ADMIN_PASSWORD` (12+ characters of your own) before the first deploy, or leave it out and read the generated password in the first deploy's log (**Deployments → View logs**, the line "Generated password").
4. Generate a domain and open it. Log in as `admin` (use the admin login link under the button), then change the password from **My account**.
5. Your own address, such as `crm.yourcompany.com`: **Settings → Networking → Custom domain**. Railway shows a CNAME and a TXT record; add both at whoever runs your domain's DNS. HTTPS is issued automatically once they resolve.

Each push to the connected branch deploys on its own. That needs Railway's GitHub app to have access to the repo, and the repo picked from Railway's list (**Settings → Source**), not typed: a name typed in different capitals (`owner/repo` for `Owner/Repo`) still deploys by hand but never on a push.

Before deploying an update that adds a required field (like the December 2026 Hot, Warm, Cold update), check that nobody has saves waiting on their phone (**Waiting to send**). A save made by the old version without the new field is refused after the update; the phone shows why, and it has to be entered again on the lead.

The volume can be attached to one running copy at a time, so each deploy has a few seconds of downtime. Visits, calls, new leads and stage moves saved in those seconds wait on the phone and go through on their own.

The Dockerfile works on any Docker host (a ₹500–1,000/month VPS is enough for a team of 20). Mount a volume at `/data`.

All settings are in [`.env.example`](.env.example).

## Backups

Everything is in one file (`rite-crm.db`).

- **Every night** (02:00, set with `BACKUP_TIME`) the app saves a gzipped copy in a `backups` folder next to the database. It keeps the last 7 days plus one a week for 8 weeks. These undo mistakes; they don't survive the server's disk failing.
- **Off the server:** set `RESEND_API_KEY` and `BACKUP_EMAIL_TO` to have each night's copy emailed to you (free Resend account; it uses HTTPS, so hosts that block email ports don't matter), and/or `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` to get it in a Telegram chat. **Team → Backups** has step-by-step setup, a "Back up now" button, the last result, and downloads of the copies kept on the server.
- Until one of those is set, the admin's home page says so. It also warns if sending fails or no backup has gone out in two days.
- **Restore:** unzip the `.gz` (7-Zip on Windows), stop the app, put the file in place of `rite-crm.db`, start the app.

**Reminder key.** Next to the database the app also keeps `push-keys.json`. Phones that turned reminders on are tied to it: copy it along with the database when moving servers, or everyone turns reminders on again (nothing else is lost).

**PIN key.** Next to the database the app keeps `pin-key.secret`. PINs are stored mixed with this key, so a leaked backup can't be used to work out anyone's PIN; the downloaded backup doesn't include it. If you move to a new server without this file, everything keeps working except salespeople's PINs: reset each one from **Team**. To avoid that, copy `pin-key.secret` once and keep it somewhere other than your backups (a password manager).

## Preview page (no server)

`node scripts/build-demo.js` writes `demo/rite-crm-preview.html`: the same app running on sample data inside the browser, for showing people before it's hosted. Nothing in it is saved. It is not for real use. The strip at the top turns the signal off and on, to try saving without signal.

## Development

```bash
npm test
```

The tests cover login with mobile number and PIN (wrong PINs, lockout that doubles, guesses sent all at once, easy PINs refused, role changes, the PIN key), admin password limits, deleted leads and restore, the activity log, backups, reports, Excel import (dates, amounts, stage words, duplicates, undo), saves sent twice and saves made offline on an earlier day, reminders (encryption checked against an independent implementation, 9 am summary, timed reminder, several at the same time sent as one, each sent once), the rule that salespeople can't see or change each other's data, admin-only actions, cities and area spelling, the admin's city list, demo done or not (required on the first visit only), the name of the person met taken from the lead, demo numbers in Reports, what the customer said (Hot, Warm and Cold, how they cool, the follow-up windows, stepping an answer down on Change date, Still deciding, ratings from an imported sheet), Setup dates, Hot, Warm, Cold, follow-ups on time and setups in Reports, leads that lost touch and leads with no next step, the pipeline groups, follow-up dates and times, quotation amounts and not-interested reasons, stage moves and days in stage, merging Visited into In follow-up (keeping when each lead's follow-up began), the pipeline, reassignment, deactivation, Excel and CSV export (the Excel file is read back to check dates, numbers and phone numbers), the forgotten-password reset, the admin's own mobile and PIN login, typing in old records with their real dates, and upgrading a first-version database.

Code layout:
- `server.js`: starts the app, creates the first admin, applies `ADMIN_RESET_PASSWORD`
- `src/app.js`: all API routes and access rules
- `src/db.js`: database schema and migrations
- `src/auth.js`: passwords and PINs (scrypt), PIN rules, sessions, login rate limit
- `src/history.js`: activity log and deleted leads
- `src/backup.js`: nightly backups and sending them off the server
- `src/reports.js`: the Reports page numbers
- `src/sheet.js`, `src/sheet-core.js`: reading .xlsx and .csv files (no outside package)
- `src/xlsx.js`: writing the Excel download (no outside package)
- `src/import.js`, `src/import-core.js`: Excel import; the `-core` files also run in the preview page
- `src/push.js`: reminders on the phone (Web Push: VAPID signing and message encryption, no outside package)
- `public/`: the web app (plain HTML, CSS and JavaScript, no build step)
- `public/sw.js`: keeps the app and recently opened pages on the phone for use without signal

## Not in version 1

- **WhatsApp or SMS reminders.** Phone reminders need each person to allow notifications, and iPhones need the home-screen app. A WhatsApp or SMS summary reaches everyone, but needs a paid messaging provider.
- **Calling from a company number with call recording.** Calls go out from the salesperson's own phone. Company-number calling needs a cloud telephony provider and is billed per minute.
- Photos (shop front, visiting card), map view, and monthly targets per salesperson.
- Adding a visit to a lead that was itself added without signal, before it has been sent.
