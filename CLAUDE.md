# Working on Yewkeep

Read README.md for the layout. The project's status, decisions and to-do list are in the "Yewkeep project overview" doc in the Claude project. Read it before starting a pass, and update it in the project with the Projects tool at the end of each pass.

## How Erik works

- Sending a request is his approval, so proceed without asking for an OK.
- Handle setup end to end. Ask him only for things that need a person, such as a credential or a CAPTCHA.
- Pick priorities from the to-do list. After each pass, report what was built, what's left, and what should come next.
- Never claim a feature on the site that isn't built.

## Deploying

- Erik never confirms deploys: a request is approval to ship it. Never ask him to reply "deploy".
- Main route: push to `main`. GitHub Actions deploys what changed (app, site or both), migrations first. This needs the repo secret `CLOUDFLARE_API_TOKEN`; until Erik adds it, the workflow logs a warning and skips the deploy, so check the Actions run.
- From the chat: `scripts/deploy.sh app|site|all`, with the Cloudflare token from the Claude project's instructions set as `CLOUDFLARE_API_TOKEN` for that one command. Erik has authorized this.
- Never write the token or any other secret into a file, a commit, memory or the project doc.
- Test locally first (`wrangler dev --local`, plus screenshots for UI changes). After a deploy, check the live site.
- Database changes ship as new files in `app/migrations/`. The deploy applies them before the new code goes out.

## Conventions

- In the app, the API routes are in `app/src/worker.js`. Feature modules sit beside it: billing, payments, mail, public (grave search), directory, partners (funeral homes) and chat. The front end is plain JS in `app/public/app.js`.
- Emails go through `sendMail` in `app/src/mail.js`, using the branded template.
- Downloadable forms are built from `tools/forms/fields.json`: `grave_opening_form.py` makes the fillable PDF and `grave_opening_form_docx.js` the Word file, both into `site/public/assets/resources/`.
- Site pages are Astro files in `site/src/pages/`. A page shows up in the footer and nav only once its path is added to `BUILT` in `site/src/data/pages.js`.
- Write copy in plain words for clerks, sextons and funeral directors. Use sentence case, and no exclamation marks.
- Design follows `brand/BRAND.md`. Take colors, type and corner sizes from the variables in `brand/tokens.css`, never a new hex value in a page. After changing a token, run `python3 brand/build.py`. Berry marks the one next step in a view.
- The office walkthrough on the transfer form page (`site/src/components/TransferWalk.astro`) copies the app's grave panel. When that panel changes, change the walkthrough too.
- Analytics on that page keeps two audiences apart: `office_demo_start`, `office_demo_step` and `office_demo_complete` for the walkthrough, `family_form_download` and `office_form_download` for the files. `template_download` still counts every download.
