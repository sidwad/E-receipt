import { mkdir } from "node:fs/promises";
import path from "node:path";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const MIGRATIONS = path.join(process.cwd(), "drizzle");

/**
 * In-process Postgres (PGlite) for local dev and tests. Pass no dir for an
 * in-memory database.
 */
export async function createLocalDb(dataDir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dataDir) await mkdir(dataDir, { recursive: true });
  const client = new PGlite(dataDir);
  const db = drizzlePglite(client, { schema });
  await migratePglite(db, { migrationsFolder: MIGRATIONS });
  return db as unknown as Db;
}

async function createDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const postgres = (await import("postgres")).default;
    // Supabase's pooler does not support prepared statements.
    const client = postgres(url, { prepare: false });
    return drizzlePostgres(client, { schema }) as unknown as Db;
  }
  if (process.env.VERCEL || process.env.RAILWAY_ENVIRONMENT) {
    throw new Error("Set DATABASE_URL (add a Postgres database to the project)");
  }
  return createLocalDb(path.join(process.cwd(), ".data", "pglite"));
}

const globalForDb = globalThis as unknown as { __db?: Promise<Db> };

/** Shared database handle for the running app. */
export function getDb(): Promise<Db> {
  globalForDb.__db ??= createDb().catch((e) => {
    globalForDb.__db = undefined; // let the next request retry
    throw e;
  });
  return globalForDb.__db;
}
