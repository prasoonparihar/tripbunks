# Reuse parts of this code

The code is under the [MIT licence](../LICENSE), so you can copy any of it into your own project, commercial or not. Keep the copyright notice. The photos have [their own licences](../README.md#licence-and-photo-credits).

It is not an npm package. Copy the files you need. They are plain TypeScript with no dependencies, and they run in a browser, a Worker or Node. Imports have no file extensions, so use a bundler such as Vite or esbuild.

| You need | Copy | Good to know |
| --- | --- | --- |
| Split a cost between people so the shares add up exactly | `shared/money.ts` | Whole cents, no floats. The spare cents go to different people each night |
| Split a stay when people are there on different nights | `splitStay` in `shared/money.ts` | Each night is split between the people there that night |
| Convert and show 34 currencies, including yen and Indian grouping | `shared/money.ts` | Rates are whole billionths, rounded with BigInt |
| Find flight dates, times and numbers in ticket text | `shared/ticket.ts`, `ticketMarks.ts`, `itinerary.ts`, `types.ts` | Rules, not AI. Leaves a field empty when unsure |
| Read a PDF or screenshot in the browser, without uploading it | `src/lib/readTicket.ts` | Needs `pdfjs-dist` and `tesseract.js`, and their files served from your own site |
| Work out beds needed each night from arrivals and departures | `shared/beds.ts` | Counts confirmed, unsure and no reply separately |
| Sign people in with a private link, a name and a PIN | `worker/auth.ts`, `worker/phones.ts` | A light lock between friends, not full accounts. Read [SECURITY.md](../SECURITY.md) first |
| Test a Cloudflare Worker with D1 and KV | `vitest.config.ts`, `test/api/helpers.ts` | Runs in the Workers runtime, without an account |

## Split a stay fairly

```ts
import { splitStay } from '../shared/money';

// Two nights at 100.00 and 80.00. Meera leaves after the first night.
const nightly = [10_000, 8_000]; // whole cents, never floats
const sleepers = [['asha', 'meera', 'ravi'], ['asha', 'ravi']];

export const owed = Object.fromEntries(splitStay(nightly, sleepers));
// { asha: 7334, meera: 3333, ravi: 7333 } adds up to exactly 18,000
```

## Read a flight ticket

```ts
import type { TripPlan } from '../shared/itinerary';
import { readTicketText } from '../shared/ticket';

// The reader needs to know the trip, so it can tell "there" from "home".
const plan: TripPlan = {
  name: 'Bangkok', arrivesIn: 'bkk', together: null, checklist: [],
  priceCurrency: 'THB', payCurrency: 'INR', budgetEachPerNight: null,
  stops: [{ city: 'bkk', name: 'Bangkok', checkIn: '2027-10-13', checkOut: '2027-10-19', picture: 'bangkok' }],
  airports: { BKK: { name: 'Bangkok', city: 'bkk' } },
};
const text = 'Tue, 12 Oct\n11:55 PM - 5:40 AM+1\nIndiGo 6E 1053\nBOM - BKK\n4 hr 15 min  Nonstop';

export const landing = readTicketText(plan, text).in;
// { date: '2027-10-13', time: '05:40', flightNo: '6E1053', airport: 'BKK' }
```

Both examples are in [`examples/`](../examples), and the unit tests run them.

## Limits

- The ticket reader is tested on made-up layouts based on common airlines and booking apps. Always let the person check the result.
- Screenshots are read in English only.
