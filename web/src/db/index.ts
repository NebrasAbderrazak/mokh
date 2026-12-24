import "server-only";
import path from "node:path";
import fs from "node:fs";
import * as schema from "./schema";

/**
 * One database for the whole server process.
 * - DATABASE_URL set: real Postgres (on a server).
 * - Not set: embedded Postgres (PGlite) in web/.data/pglite, so the app runs
 *   locally with no Docker or database server.
 * Migrations in web/drizzle run on first use.
 */

type Db = Awaited<ReturnType<typeof open>>;
const g = globalThis as unknown as { __mokhDb?: Promise<Db> };

async function open() {
  const migrationsFolder = path.join(process.cwd(), "drizzle");
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    const db = drizzle(new Pool({ connectionString: url, max: 5 }), { schema });
    await migrate(db, { migrationsFolder });
    return db;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  // PGLITE_DIR lets a local copy run on its own database (e.g. the portfolio screenshots).
  const dir = process.env.PGLITE_DIR ? path.resolve(process.env.PGLITE_DIR) : path.join(process.cwd(), ".data", "pglite");
  fs.mkdirSync(dir, { recursive: true });
  const db = drizzle(new PGlite(dir), { schema });
  await migrate(db, { migrationsFolder });
  return db as unknown as ReturnType<typeof import("drizzle-orm/node-postgres").drizzle<typeof schema>>;
}

export function db(): Promise<Db> {
  g.__mokhDb ??= open().catch((e) => {
    g.__mokhDb = undefined;
    throw e;
  });
  return g.__mokhDb;
}

export { schema };
