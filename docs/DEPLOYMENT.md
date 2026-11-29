# Deployment — Vercel + Neon (free tiers)

## 1. Database (Neon free plan)
1. Create a Neon project (region near Pakistan users, e.g. AWS ap-southeast-1 / Singapore).
2. Create two branches/databases: **demo** now, **production** later (isolated — never share).
3. Copy the **pooled** connection string (`…-pooler…`, `sslmode=require`) → `DATABASE_URL`, and the **direct** string → `DATABASE_URL_UNPOOLED`.

## 2. Vercel project `lodhran-traders`
- Framework: Next.js. Build command `npm run build`. Node 20+.
- Environment variables (Production): `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `APP_ENV=demo` (or `production`).
- Never put passwords in the repository; seed passwords are generated and printed once.

## 3. Migrate and seed (from a trusted machine or CI)
```bash
DATABASE_URL_UNPOOLED=… npm run db:migrate
DATABASE_URL=… APP_ENV=demo npm run db:seed-demo     # prints owner/staff credentials once
```
Migrations are additive and versioned in `drizzle/`; run `npm run db:migrate` before each deployment that adds one.

## 4. Verify
- `GET /api/health` → `{"ok":true,"db":"up"}`
- Sign in as owner and staff; check dashboard, a POS sale, PDF, Excel export, reports, mobile layout.
- Staff must get 403 on `/api/export/*` and be redirected from `/profit-loss`.

## Backups
Neon free plan provides point-in-time restore for a limited window (check the console for the current limit). Before go-live: take a `pg_dump` of production, restore it into a scratch Neon branch and open the app against it once to prove restore works. Keep weekly Excel exports off-site as a practical extra copy.
