# Working on Yewkeep

Read README.md for the layout. The project's status, decisions and to-do list are in the "Yewkeep project overview" doc in the Claude project. Read it before starting a pass, and hand Erik an updated copy at the end of each pass.

## How Erik works

- Sending a request is his approval, so proceed without asking for an OK.
- Handle setup end to end. Ask him only for things that need a person, such as a credential or a CAPTCHA.
- Pick priorities from the to-do list. After each pass, report what was built, what's left, and what should come next.
- Never claim a feature on the site that isn't built.

## Deploying

- Push to `main`, and GitHub Actions deploys what changed. The Cloudflare token lives only in the repo's Actions secret.
- Don't put the token or any other secret in a file, a commit, memory or the project doc.
- Test locally first (`wrangler dev --local`, plus screenshots for UI changes). After a deploy, check the live site.
- Database changes ship as new files in `app/migrations/`. The deploy applies them before the new code goes out.

## Conventions

- In the app, the API routes are in `app/src/worker.js`. Feature modules sit beside it: billing, payments, mail, public (grave search), directory, partners (funeral homes) and chat. The front end is plain JS in `app/public/app.js`.
- Emails go through `sendMail` in `app/src/mail.js`, using the branded template.
- Site pages are Astro files in `site/src/pages/`. A page shows up in the footer and nav only once its path is added to `BUILT` in `site/src/data/pages.js`.
- Write copy in plain words for clerks, sextons and funeral directors. Use sentence case, and no exclamation marks.
