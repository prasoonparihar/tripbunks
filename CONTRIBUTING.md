# Contributing

Thanks for helping. Small, focused changes are the easiest to review. For anything large, such as support for other destinations, open an issue first so we can agree on the approach.

## Set up

Follow the [quick start](README.md#quick-start). Then check that everything passes before you change anything:

```sh
npm run check
npm test
```

The browser tests need Playwright's browsers once, and the `.dev.vars` file from the quick start:

```sh
npx playwright install chromium webkit
npm run e2e
```

## Find your way around

| Folder | What is in it |
| --- | --- |
| `shared/` | Pure rules used by both sides: beds, costs, votes, ticket reading |
| `worker/` | API, link and PIN checks, ticket storage |
| `migrations/`, `seed/` | Database tables, then the demo trip |
| `src/screens/` | The site: `joining`, `trip`, `stays`, `money` and `organise` |
| `src/lib/` | What the screens share, such as API calls and form logic |
| `scripts/` | Starting, deploying, updating and screenshots |
| `test/` | `unit`, `api` and `e2e` tests |

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the parts fit together and has a "where to change what" table.

## Rules for code

- Put types on exported functions. Prefer small, pure functions.
- Do not hide errors in an empty `catch`.
- Every rule in `shared/` needs a unit test. API changes need a test in `test/api/`.
- Money is whole minor units (such as cents or paise) held as integers, never floats.
- Dates and times are local wall-clock text, such as `2027-10-13` and `07:20`. Never convert time zones.
- Text people type is untrusted. Show it as text, never as HTML.
- Never edit a migration that has been released. Add a new numbered file.
- Write text on the site in short, plain English.

## Keep private things private

Never commit or paste real names, bookings, tickets, link codes, secrets or Cloudflare ids. Use the made-up demo people. Make up ticket text for tests instead of using a real ticket. Check screenshots for all of these, and for the address bar, which shows the group code.

## Send a pull request

1. Fork the repository and create a branch.
2. Make one change per pull request, with tests.
3. Run `npm run check` and `npm test`. Run `npm run e2e` if you changed the site.
4. Update the docs if behaviour, commands or limits changed.
5. Say what changed and why. Add before and after pictures for visible changes.

By contributing, you agree that your code is released under the [MIT licence](LICENSE). Only add photos or other media that you may share, and add their credit and licence to the README.

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md). Please report security problems privately, as [SECURITY.md](SECURITY.md) explains, not in an issue.
