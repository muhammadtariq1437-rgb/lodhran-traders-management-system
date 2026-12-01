#!/bin/sh
# Recreate the local demo DB with known demo passwords (local only).
set -e
su postgres -c "psql -q -c 'DROP DATABASE IF EXISTS lodhran_dev WITH (FORCE)' -c 'CREATE DATABASE lodhran_dev'"
set -a; . ./.env; set +a
npm run -s db:migrate
SEED_OWNER_PASSWORD=Owner-Demo-2026 SEED_STAFF_PASSWORD=Staff-Demo-2026 npx tsx scripts/seed.ts --demo > /dev/null
echo reseeded
