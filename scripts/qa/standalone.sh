#!/bin/sh
# Build exactly like Vercel (only traced files) and run it isolated on :3100.
set -e
fuser -k 3100/tcp 2>/dev/null || true
NEXT_STANDALONE=1 npm run -s build > /tmp/sa-build.log 2>&1 || { tail -20 /tmp/sa-build.log; exit 1; }
rm -rf /tmp/sa && mkdir -p /tmp/sa/.next && cp -r .next/standalone/. /tmp/sa/ && cp -r .next/static /tmp/sa/.next/static
set -a; . ./.env; set +a
cd /tmp/sa && PORT=3100 HOSTNAME=127.0.0.1 nohup node server.js > /tmp/sa.log 2>&1 &
sleep 5; curl -s localhost:3100/api/health; echo
