'use strict';

const path = require('path');
const { openDb } = require('./src/db');
const { createApp, ensureAdmin, resetAdminPassword } = require('./src/app');
const { TZ } = require('./src/util');

async function main() {
  const dbFile = process.env.DB_FILE || path.join(__dirname, 'data', 'rite-crm.db');
  const db = openDb(dbFile);

  const admin = await ensureAdmin(db);
  if (admin) {
    console.log('------------------------------------------------------------');
    console.log(`Created the first admin account. Username: ${admin.username}`);
    if (admin.generated) {
      console.log(`Generated password: ${admin.password}`);
      console.log('Log in and change it from the "Me" page. It will not be shown again.');
    }
    console.log('------------------------------------------------------------');
  }

  const reset = await resetAdminPassword(db);
  if (reset) {
    const line = {
      reset: `The password for admin "${reset.username}" was set from ADMIN_RESET_PASSWORD. Log in with it, then remove ADMIN_RESET_PASSWORD from the server settings.`,
      already_used: 'ADMIN_RESET_PASSWORD was already used once and changes nothing now. Remove it from the server settings.',
      no_such_admin: `ADMIN_RESET_PASSWORD did nothing: there is no admin with the username "${reset.username}". Set ADMIN_USERNAME to the admin's username and restart.`,
    }[reset.status];
    console.warn(line);
  }

  const app = createApp({ db });
  app.locals.backups.start();
  app.locals.reminders.start();
  const port = Number(process.env.PORT || 3000);
  const server = app.listen(port, () => {
    console.log(`Rite CRM running on http://localhost:${port} (database: ${dbFile}, time zone: ${TZ})`);
  });

  const shutdown = () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
