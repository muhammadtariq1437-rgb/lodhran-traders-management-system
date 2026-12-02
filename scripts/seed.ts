/**
 * Seeds an organization (chart of accounts, roles, units, expense categories, payment methods, cash account,
 * walk-in customer and the 39 confirmed medicine names) plus an owner and a staff user.
 * Pass --demo to add clearly fictional demonstration transactions.
 * Generated passwords are printed ONCE to this console and never stored in plain text.
 */
import "dotenv/config";
import { db, schema, sqlClient } from "../src/db";
import { setupOrganization, createUserTx } from "../src/server/master/setup";
import { generatePassword } from "../src/server/master/password";
import { seedDemoData } from "../src/server/demo/demo";
import { ALL_PERMISSIONS } from "../src/lib/permissions";

async function main() {
  const demo = process.argv.includes("--demo");
  const existing = await db.query.organizations.findFirst();
  if (existing) {
    console.log("An organization already exists — seed skipped (use the in-app demo reset instead).");
    await sqlClient.end();
    return;
  }
  const ownerUser = process.env.SEED_OWNER_USERNAME || "owner";
  const staffUser = process.env.SEED_STAFF_USERNAME || "staff";
  const fromEnv = !!(process.env.SEED_OWNER_PASSWORD && process.env.SEED_STAFF_PASSWORD);
  const ownerPw = process.env.SEED_OWNER_PASSWORD || generatePassword();
  const staffPw = process.env.SEED_STAFF_PASSWORD || generatePassword();
  const { org, branch, ctx } = await db.transaction(async (tx) => {
    const r = await setupOrganization(tx, {
      name: "Lodhran Traders", demo: demo || process.env.APP_ENV !== "production", legacyBrand: true,
      business: { representative: "Dr M Faheem", phones: ["0304-4294952", "0340-8883009"], tagline: "Dealers in All Kinds of Poultry Medicines" },
    });
    const owner = await createUserTx(tx, r.org.id, { name: "Dr M Faheem", username: ownerUser, password: ownerPw, roleKey: "owner" });
    await createUserTx(tx, r.org.id, { name: "Sales Staff", username: staffUser, password: staffPw, roleKey: "sales" });
    await tx.insert(schema.subscriptions).values({ organizationId: r.org.id, plan: "founder", billing: "free", price: "0", status: "active", notes: "First client (founder plan)" });
    return { ...r, ctx: { ...r.ctx, userId: owner.id } };
  });
  if (demo) {
    await seedDemoData({ organizationId: org.id, branchId: branch.id, userId: ctx.userId, permissions: new Set(ALL_PERMISSIONS) });
    console.log("Demo data seeded.");
  }
  console.log("\n=== Initial credentials ===");
  if (fromEnv) {
    // Never echo passwords supplied via environment (they would end up in build logs).
    console.log(`Owner : ${ownerUser} / (password from SEED_OWNER_PASSWORD)`);
    console.log(`Staff : ${staffUser} / (password from SEED_STAFF_PASSWORD)   (role: Sales)`);
  } else {
    console.log(`Owner : ${ownerUser} / ${ownerPw}   (shown once — store securely)`);
    console.log(`Staff : ${staffUser} / ${staffPw}   (role: Sales)`);
  }
  console.log("===============================================================\n");
  await sqlClient.end();
}
main().catch(async (e) => { console.error(e); await sqlClient.end(); process.exit(1); });
