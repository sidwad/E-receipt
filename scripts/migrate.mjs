// Apply database migrations (drizzle/*.sql) to DATABASE_URL.
// Runs before every `npm start`, so the app never serves a database without its tables.
// Uses only runtime dependencies.
import path from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  if (process.env.RAILWAY_ENVIRONMENT || process.env.VERCEL) {
    console.error("DATABASE_URL is not set on this service");
    process.exit(1);
  }
  console.log("DATABASE_URL is not set: the app uses its local database and migrates it itself");
  process.exit(0);
}
const client = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
try {
  await migrate(drizzle(client), { migrationsFolder: path.join(process.cwd(), "drizzle") });
  // Name the database, without its password, so a wrong DATABASE_URL shows in the logs.
  const { host, port, database } = client.options;
  console.log(`Migrations applied to ${database} on ${host[0]}:${port[0]}`);
} finally {
  await client.end();
}
