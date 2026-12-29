# Yewkeep

Cemetery management software. The marketing site is https://yewkeep.com and the app is https://app.yewkeep.com. Both run on Cloudflare.

## What's here

| Folder | What it is |
|---|---|
| `app/` | The app: one Cloudflare Worker (`yewkeep-app`) that serves the API, the one-page front end in `public/`, public grave search (`/graves`) and the cemetery directory (`/cemeteries`). The D1 database is `cemetery-office`, with its changes in `migrations/`. |
| `site/` | The marketing site, built with Astro. `npm run build` makes the prototype used for review, with relative links. `npm run build:prod` makes the production build. |
| `site-prod/` | The production site worker (`yewkeep`). It serves the built site and passes `/graves` and `/cemeteries` to the app. Its `dist/` is copied in at deploy time and isn't committed. |
| `brand/` | The brand: `BRAND.md` has the rules, `tokens.css` the colors, type and shapes, and `build.py` copies them into the site and the app and makes the images, icons and print fonts. |
| `tools/` | One-off scripts: Michigan directory data, Stripe sandbox setup, test helpers. |
| `scripts/deploy.sh` | Deploys the app, the site, or both. |

## Deploying

Run `scripts/deploy.sh app|site|all` with `CLOUDFLARE_API_TOKEN` set in the environment for that command only.

Pushing to `main` also deploys through GitHub Actions (`.github/workflows/deploy.yml`), once the repository secret `CLOUDFLARE_API_TOKEN` is set under Settings, Secrets and variables, Actions:

- a change in `app/` deploys the app, applying any new database migrations first
- a change in `site/` or `site-prod/` rebuilds and deploys the site
- to redeploy everything by hand, open **Actions**, then **Deploy**, then **Run workflow**

App secrets such as the Stripe key are stored as Worker secrets on Cloudflare, set with `wrangler secret put`. They're never kept in this repo.

## Working locally

```sh
cd app && npm ci
npx wrangler d1 migrations apply cemetery-office --local
npx wrangler dev --local          # http://localhost:8787

cd site && npm ci && npm run build  # prototype build in site/dist
```

## Rules

- Never commit secrets: tokens, API keys, `.dev.vars` or `.env` files.
- Database changes go in a new numbered file in `app/migrations/`. Never edit a migration that's already been applied.
- The site only claims features that are built. Placeholder pages stay out of the footer: see `BUILT` in `site/src/data/pages.js`.
- The project's status, decisions and to-do list live in the "Yewkeep project overview" doc in the Claude project.
