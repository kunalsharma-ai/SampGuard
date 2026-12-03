// Runs once, on first start with an empty data volume (docker-entrypoint-initdb.d).
// Creates a least-privilege application user; the server never uses the root account.
const dbName = process.env.MONGO_APP_DB || 'sampguard';
const user = process.env.MONGO_APP_USER;
const pwd = process.env.MONGO_APP_PASSWORD;

if (!user || !pwd) {
  throw new Error('MONGO_APP_USER and MONGO_APP_PASSWORD must be set');
}

db.getSiblingDB(dbName).createUser({
  user,
  pwd,
  roles: [{ role: 'readWrite', db: dbName }],
});

print(`Created application user "${user}" on database "${dbName}"`);
