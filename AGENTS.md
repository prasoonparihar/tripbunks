# TripBunks
A self-hosted website for planning group trips: friends confirm flights and nights, add tickets and vote on stays. It works out who needs a bed where and what each person owes.

## Stack
TypeScript, React, Vite, Cloudflare Workers with D1 (answers) and KV (tickets), Vitest, Playwright. Tickets are read on the phone with pdf.js and Tesseract.

## Layout
- `shared/`: pure rules used by both sides (beds, costs, votes, ticket reading)
- `worker/`: API, link, PIN and admin checks, ticket storage
- `migrations/`, `seed/`: tables, then the demo trip
- `src/screens/`: the site, one folder for each part (`joining`, `trip`, `stays`, `money`, `organise`)
- `src/lib/`: what the screens share, such as API calls and form logic
- `scripts/`: start, deploy helpers, update and screenshots
- `test/`: `unit`, `api`, `e2e`

## Rules
- Types on exported functions, small pure functions, no silent `catch`.
- Every rule in `shared/` has a unit test.
- Money is whole minor units (integers), never floats.
- Dates and times are local wall-clock strings. Never convert time zones.
- Text people type is untrusted: render it as text, never HTML.
- The demo trip uses made-up people and stays. Never commit real names, bookings, link codes or database ids.

## Commands
- `npm ci`, then `npm start`: a local copy with the demo trip. It prints the two links to open.
- `npm run check`: types. `npm test`: unit and API tests. `npm run e2e`: browser tests, which need `npx playwright install chromium webkit` once.
- Run `npm run check` and `npm test` before saying a change is done.

## More detail
- `docs/ARCHITECTURE.md`: tables, API routes and "Where to change what".
- `docs/REUSE.md`: parts that work on their own, with tested examples.

## Setting up a live site for someone
Follow `docs/SELF-HOSTING.md` in order. It says which steps have not been tested on a real account, so check each result and tell the person if one differs.

Do yourself: install, tests, `wrangler d1 create`, `wrangler kv namespace create`, putting the ids in `wrangler.jsonc`, `npm run deploy`.

Leave to the person:
- Making the Cloudflare account, `npx wrangler login`, and accepting any terms.
- Choosing the setup password in step 7, in their own terminal. It opens every answer on the site, so never ask for it in the chat, print it or commit it. The deploy script makes the other secret.
- Opening the site, pressing "I run this site" and filling in "Make your trip".

Ask first, every time:
- Before `npm run deploy`, and before creating anything in their account.
- Before `npm run seed:live`. It loads `seed/trip.json`, which is the made-up demo until someone changes it.
- Before deleting a Worker, database or KV namespace. That deletes everyone's answers for good.

Never make the live site public or indexable. It holds a private group's travel plans.
