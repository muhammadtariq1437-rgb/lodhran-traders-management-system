import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type DB = PostgresJsDatabase<typeof schema>;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export type DbOrTx = DB | Tx;

declare global {
  // eslint-disable-next-line no-var
  var __lodhranSql: ReturnType<typeof postgres> | undefined;
}

function createClient() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  // prepare:false keeps compatibility with transaction-mode poolers (Neon/Supabase pooler).
  return postgres(url, { max: process.env.VERCEL ? 3 : 10, prepare: false, idle_timeout: 20, types: {} });
}

const client = globalThis.__lodhranSql ?? createClient();
if (process.env.NODE_ENV !== "production") globalThis.__lodhranSql = client;

export const sqlClient = client;
export const db: DB = drizzle(client, { schema });
export { schema };
