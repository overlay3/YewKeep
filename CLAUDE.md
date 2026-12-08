# Working on Yewkeep

Read README.md for the layout. The project's status, decisions and to-do list are in the "Yewkeep project overview" doc in the Claude project. Read it before starting a pass, and update it in the project with the Projects tool at the end of each pass.

## How Erik works

- Sending a request is his approval, so proceed without asking for an OK.
- Handle setup end to end. Ask him only for things that need a person, such as a credential or a CAPTCHA.
- Pick priorities from the to-do list. After each pass, report what was built, what's left, and what should come next.
- Never claim a feature on the site that isn't built.

## Deploying

- Deploy from the chat with `scripts/deploy.sh app|site|all`. Use the Cloudflare token from the Claude project's instructions, set as `CLOUDFLARE_API_TOKEN` for that one command. Erik has authorized this.
- GitHub Actions also deploys on every push to `main`, but only if the repo secret `CLOUDFLARE_API_TOKEN` is set. It isn't set yet, so the workflow skips the deploy.
- Never write the token or any other secret into a file, a commit, memory or the project doc.
- Test locally first (`wrangler dev --local`, plus screenshots for UI changes). After a deploy, check the live site.
- Database changes ship as new files in `app/migrations/`. The deploy applies them before the new code goes out.

## Conventions

- In the app, the API routes are in `app/src/worker.js`. Feature modules sit beside it: billing, payments, mail, public (grave search), directory, partners (funeral homes) and chat. The front end is plain JS in `app/public/app.js`.
- Emails go through `sendMail` in `app/src/mail.js`, using the branded template.
- Downloadable forms are built from `tools/forms/fields.json`: `grave_opening_form.py` makes the fillable PDF and `grave_opening_form_docx.js` the Word file, both into `site/public/assets/resources/`.
- Site pages are Astro files in `site/src/pages/`. A page shows up in the footer and nav only once its path is added to `BUILT` in `site/src/data/pages.js`.
- Write copy in plain words for clerks, sextons and funeral directors. Use sentence case, and no exclamation marks.
