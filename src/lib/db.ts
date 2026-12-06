/**
 * The portal's own data (people, sessions, settings, uploads, the Drive list)
 * in Postgres: Neon online, or PGlite in data/pglite on this computer (see
 * src/lib/sql.ts). Member e-mail addresses live only there, never in the code
 * repository. Load or move the people list with `npm run db:import`.
 *
 * Nothing outside src/lib talks to SQL directly.
 *
 * Server only.
 */
import { io } from "next/cache";
import { adminEmails } from "@/lib/admins";
import { connect, migrate, type Db } from "@/lib/sql";

export type { Db };

declare global {
  var __racPg: Promise<Db> | undefined;
}

/** The database, ready to use. The first call connects, creates missing tables and pins the ADMIN_EMAILS admins. */
export async function getDb(): Promise<Db> {
  // Tell Next that what follows is I/O: it waits for the request instead of
  // running during prerendering. Resolves at once in a request.
  await io();
  // Kept on globalThis so hot reloads in development reuse one connection.
  globalThis.__racPg ??= open().catch((e) => {
    globalThis.__racPg = undefined;
    throw e;
  });
  return globalThis.__racPg;
}

async function open(): Promise<Db> {
  if (!process.env.DATABASE_URL?.trim() && process.env.VERCEL) {
    throw new Error("DATABASE_URL isn't set. Add it in Vercel under Settings → Environment Variables, then redeploy.");
  }
  const db = await connect();
  await migrate(db);
  await pinAdmins(db);
  return db;
}

/** Gives every ADMIN_EMAILS address an active System admin account, creating it if needed. */
async function pinAdmins(db: Db) {
  const at = now();
  const statements = [...adminEmails()].map((email) => ({
    text: `INSERT INTO users (email, role, active, created_at, updated_at) VALUES ($1, 'admin', true, $2, $2)
           ON CONFLICT (email) DO UPDATE SET role = 'admin', active = true, updated_at = $2
           WHERE users.role <> 'admin' OR NOT users.active`,
    params: [email, at],
  }));
  if (statements.length > 0) await db.batch(statements);
}

export const now = () => new Date().toISOString();

/**
 * "IN ($3, $4)" for a list of values whose first parameter number is `from`.
 * Only builds placeholders; the values still go in as parameters.
 */
export function placeholders(count: number, from: number): string {
  return `(${Array.from({ length: count }, (_, i) => `$${from + i}`).join(", ")})`;
}
