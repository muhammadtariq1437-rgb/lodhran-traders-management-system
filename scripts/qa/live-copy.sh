#!/bin/sh
# Recreate the local DB exactly like live: demo seed, then the same one-time go-live script.
set -e
./scripts/qa/reseed-local.sh > /dev/null
set -a; . ./.env; set +a
npx tsx scripts/go-live.ts
