# Group trip planner
A self-hosted website for planning one group trip: friends confirm flights and nights, add tickets and vote on stays. It works out who needs a bed where and what each person owes.

## Stack
TypeScript, React, Vite, Cloudflare Workers with D1 (answers) and KV (tickets), Vitest, Playwright. Tickets are read on the phone with pdf.js and Tesseract.

## Layout
- `shared/`: pure rules used by both sides (beds, costs, votes, ticket reading)
- `worker/`: API, link, PIN and admin checks, ticket storage
- `migrations/`, `seed/`: tables, then the demo trip
- `src/screens/`, `src/steps/`: the site
- `test/`: `unit`, `api`, `e2e`

## Rules
- Types on exported functions, small pure functions, no silent `catch`.
- Every rule in `shared/` has a unit test.
- Money is whole minor units (integers), never floats.
- Dates and times are local wall-clock strings. Never convert time zones.
- Text people type is untrusted: render it as text, never HTML.
- The demo trip uses made-up people and stays. Never commit real names, bookings, link codes or database ids.
