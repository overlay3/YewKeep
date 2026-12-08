#!/usr/bin/env bash
# Deploys Yewkeep to Cloudflare. Usage: scripts/deploy.sh [app|site|all]   (default: all)
# Needs CLOUDFLARE_API_TOKEN in the environment (GitHub Actions passes it from the repo secret).
# Never write the token into a file in this repo.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TARGET="${1:-all}"
: "${CLOUDFLARE_API_TOKEN:?CLOUDFLARE_API_TOKEN must be set in the environment}"
export CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-7bfcdf08686c43a7d834727e21482407}"

deploy_app() {
  echo "== App (app.yewkeep.com)"
  cd "$ROOT/app"
  [ -d node_modules ] || npm ci --no-audit --no-fund
  # Database changes go first: the new code expects them.
  npx wrangler d1 migrations apply cemetery-office --remote
  npx wrangler deploy
}

deploy_site() {
  echo "== Site (yewkeep.com)"
  cd "$ROOT/site"
  [ -d node_modules ] || npm ci --no-audit --no-fund
  npm run build:prod
  rm -rf "$ROOT/site-prod/dist" && cp -r dist "$ROOT/site-prod/dist"
  cd "$ROOT/site-prod"
  "$ROOT/site/node_modules/.bin/wrangler" deploy
}

case "$TARGET" in
  app) deploy_app ;;
  site) deploy_site ;;
  all) deploy_app; deploy_site ;;
  *) echo "Usage: scripts/deploy.sh [app|site|all]" >&2; exit 1 ;;
esac
