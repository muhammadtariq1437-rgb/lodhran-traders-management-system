/**
 * Creates the software owner's admin login from environment variables (run on every deploy; does nothing
 * when the variables are missing or the admin already exists). Set PLATFORM_ADMIN_RESET=1 once to change
 * the password to the value in PLATFORM_ADMIN_PASSWORD.
 */
import "dotenv/config";
import { sqlClient } from "../src/db";
import { ensurePlatformAdmin } from "../src/server/saas/platform-core";

async function main() {
  const u = process.env.PLATFORM_ADMIN_USERNAME, p = process.env.PLATFORM_ADMIN_PASSWORD;
  if (!u || !p) return console.log("platform-admin: PLATFORM_ADMIN_USERNAME / PLATFORM_ADMIN_PASSWORD not set — skipped.");
  const r = await ensurePlatformAdmin(u, process.env.PLATFORM_ADMIN_NAME || "Admin", p, process.env.PLATFORM_ADMIN_RESET === "1");
  console.log(`platform-admin: ${r}.`);
}
main().then(() => sqlClient.end()).catch(async (e) => { console.error(e instanceof Error ? e.message : e); await sqlClient.end(); process.exit(1); });
