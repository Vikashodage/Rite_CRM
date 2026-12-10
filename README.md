# Rite CRM

Internal CRM for a field sales team. Salespeople log the shops they visit, what was said, and when to come back or call. The home screen shows what's overdue, due today and due tomorrow, with a call button on every row.

Works in any phone browser and can be added to the home screen like an app. One small Node.js server and one SQLite database file. No monthly software licence.

## What it does

**For each lead (shop / business)**
- Business name, type of business, status (new, interested, converted, not interested)
- City, area within the city, address or landmark, and an optional GPS pin from the phone
- Owner, manager and staff: name and mobile for each (at least one mobile required)
- Full history: every visit and call with date, who you met, what they said, and the next follow-up
- Tap to call (opens the phone dialer) or WhatsApp any contact; "Directions" opens Google Maps

**Follow-ups**
- Each visit or call sets the next follow-up: a date, visit or call, and a note ("bring price list")
- Home screen: overdue, today, tomorrow, and a count for the rest of the week
- Plan screen: a 14-day strip with a count per day; tap a day to see that day's list
- Change the date without logging a visit ("shop was closed"); the change is kept in history

**Access**
- The admin creates accounts. Salespeople see only their own leads; the admin sees everyone's and can filter by person.
- Admin can reassign one lead or all of someone's leads, deactivate an account (signs them out at once), reset passwords, delete leads, export everything to CSV (opens in Excel), and download a full backup.
- Salespeople cannot delete leads, export data, or see who else has which shop. If they enter a number that another salesperson already has, they get a warning without any details.

**Small things that matter in the field**
- Unsaved form text survives the app being closed or the phone locking.
- Numbers typed as `098220 11111`, `+91 98220 11111` or `9822011111` are all recognised as the same number.
- If there's no signal, saving fails with a clear message and nothing typed is lost.

## Run it on your computer

Needs Node.js 22 or newer.

```bash
npm install
```

```bash
ADMIN_PASSWORD='pick-a-strong-one' npm start
```

Open http://localhost:3000 and log in as `admin` with that password. Add your salespeople from the **Team** tab.

To try it with demo data first (on an empty database):

```bash
npm run seed
```

Demo logins: `admin` / `admin-demo-1`, `ravi` / `ravi-demo-1`, `priya` / `priya-demo-1`. Delete the `data/` folder to start fresh.

## Put it online for the team

The team's phones need to reach it over HTTPS (also required for the GPS button). Any host that runs Node.js or Docker and gives you a **persistent disk** works. Without a persistent disk you lose all data on every redeploy.

Example with Railway:
1. Create a project from this GitHub repo.
2. Add a volume mounted at `/data`.
3. Set variables: `DB_FILE=/data/rite-crm.db`, `ADMIN_PASSWORD=<strong password>`, `NODE_ENV=production`.
4. Generate a domain and open it. Log in as `admin`.

The Dockerfile works on any Docker host (a ₹500–1,000/month VPS is enough for a team of 20). Mount a volume at `/data`.

All settings are in [`.env.example`](.env.example).

## Backups

Everything is in one file (`rite-crm.db`). From **Team → My account**, the admin can download a full backup. Do this weekly and keep it off the server (Google Drive, email to yourself). To restore, stop the app and replace the database file with the backup.

## Preview page (no server)

`node scripts/build-demo.js` writes `demo/rite-crm-preview.html`: the same app running on sample data inside the browser, for showing people before it's hosted. Nothing in it is saved. It is not for real use.

## Development

```bash
npm test
```

The tests cover login, the rule that salespeople can't see or change each other's data, admin-only actions, follow-up dates, reassignment, deactivation and CSV export.

Code layout:
- `server.js`: starts the app, creates the first admin
- `src/app.js`: all API routes and access rules
- `src/db.js`: database schema and migrations
- `src/auth.js`: passwords (scrypt), sessions, login rate limit
- `public/`: the web app (plain HTML, CSS and JavaScript, no build step)

## Not in version 1

- **Push reminders when the app is closed.** The reminder today is the home screen and the red badge when you open it. A 9 am WhatsApp or SMS summary per salesperson is the most reliable next step; it needs a paid messaging provider.
- **Calling from a company number with call recording.** Calls go out from the salesperson's own phone. Company-number calling needs a cloud telephony provider and is billed per minute.
- **Offline entry.** Saving needs signal. Unsaved text is kept on the phone, but nothing is queued for later.
- Photos (shop front, visiting card), Excel import of an existing list, map view, and monthly targets per salesperson.
