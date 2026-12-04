// Runs on every `docker compose up` (service "mongo-init"), after MongoDB is healthy.
// Makes sure the least-privilege application user exists AND has the password that is in .env.
// This fixes "Authentication failed" when the password in .env was changed after the first start
// (MongoDB's own init scripts only run once, on an empty data volume).
// Never prints the password.
const dbName = process.env.MONGO_APP_DB || 'sampguard';
const user = process.env.MONGO_APP_USER;
const pwd = process.env.MONGO_APP_PASSWORD;

if (!user || !pwd) {
  print('ERROR: MONGO_APP_USER and MONGO_APP_PASSWORD must be set in .env');
  quit(1);
}
if (!/^[A-Za-z0-9._~-]+$/.test(pwd)) {
  print('ERROR: MONGO_APP_PASSWORD may only contain letters, digits and - _ . ~ (it is placed inside the connection URI)');
  quit(1);
}

// A fresh replica set needs a few seconds to elect itself primary before users can be written.
let primary = false;
for (let i = 0; i < 60 && !primary; i++) {
  try { primary = db.hello().isWritablePrimary === true; } catch (e) { /* not ready yet */ }
  if (!primary) sleep(1000);
}
if (!primary) {
  print('ERROR: MongoDB did not become primary within 60 seconds');
  quit(1);
}

const appDb = db.getSiblingDB(dbName);
const roles = [{ role: 'readWrite', db: dbName }];
if (appDb.getUser(user)) {
  appDb.updateUser(user, { pwd, roles });
  print(`App user "${user}" on "${dbName}": password and roles synced from .env`);
} else {
  appDb.createUser({ user, pwd, roles });
  print(`App user "${user}" created on "${dbName}"`);
}
