# Architecture

This page describes what the code does today. For setup, see the [README](../README.md). For putting it online, see [SELF-HOSTING.md](SELF-HOSTING.md). For what is protected and what is not, see [SECURITY.md](../SECURITY.md).

- [System context](#system-context)
- [Requests and access](#requests-and-access)
- [Adding a ticket](#adding-a-ticket)
- [Database](#database)
- [From answers to beds and costs](#from-answers-to-beds-and-costs)
- [API routes](#api-routes)
- [Where to change what](#where-to-change-what)
- [Design decisions](#design-decisions)

## System context

```mermaid
flowchart LR
  subgraph phone["Phone or laptop"]
    site["React site<br/>src/"]
    reader["Ticket reader<br/>pdf.js and Tesseract"]
    rulesA["Rules<br/>shared/"]
  end
  subgraph cf["Your Cloudflare account"]
    worker["Worker<br/>worker/"]
    rulesB["Rules<br/>shared/"]
    assets["Built pages, photos<br/>and reading data"]
    d1[("D1<br/>answers and stays")]
    kv[("KV<br/>ticket files")]
  end
  fx["api.frankfurter.dev<br/>exchange rate"]

  site --- reader
  site --- rulesA
  site -->|"HTTPS: page and JSON API"| worker
  worker --- rulesB
  worker --> assets
  worker --> d1
  worker --> kv
  worker -->|"when the rate is over 12 hours old"| fx
```

- The Worker handles `/`, `/t/*`, `/o/*` and `/api/*`. Cloudflare serves other files, such as scripts and photos, without running it.
- `npm run deploy` publishes one Worker that serves the pages and the API. The same code can also run as a Cloudflare Pages project: `scripts/pages.mjs` bundles the Worker as `_worker.js` and lists the paths that need it.
- While the page is on screen, the site asks for the whole trip again every 20 seconds, and also after each save. There are no live connections.
- A trip with two currencies needs an exchange rate. It is fetched in the background after someone loads the trip. If that fails, the last known rate stays in use.

## Requests and access

Access adds up: the group link, then a name and PIN, then being an admin on this device. The setup password (`/#site`, `worker/site.ts`) is for making the first admin, getting back in, and backups. Copies from before it have an owner's link, `/o/ORGANISER_CODE`, which does the same.

```mermaid
sequenceDiagram
  autonumber
  actor F as Friend
  actor O as Owner or invited admin
  participant W as Worker
  participant D as D1

  Note over F,D: Group link
  F->>W: Open /t/GROUP_CODE
  W-->>F: The page (the same for any code)
  F->>W: GET /api/trip with X-Trip-Code header
  alt Code is wrong
    W-->>F: 401, needs the group link
  else Code is right
    W->>D: Read the trip
    W-->>F: Trip without private details
  end

  Note over F,D: Name and PIN
  F->>W: POST /api/claim with name and PIN
  alt Nobody has claimed the name
    W->>D: Store the PIN as a keyed hash
    W-->>F: Cookie trip_phone
  else Name is claimed
    W->>D: Use up one of 5 tries, then compare
    W-->>F: Cookie, or 403, or 423 when locked
  else PIN was reset
    F->>W: Also send an admin's one-time code
    W->>D: Check the code, store the new PIN
    W-->>F: Cookie trip_phone
  else Name is new
    W->>D: Add the person, waiting for approval
    W-->>F: Cookie trip_phone
  end

  Note over O,D: Becoming an admin
  alt Owner's link
    O->>W: Open /o/ORGANISER_CODE
    W-->>O: Cookie trip_owner for an hour, forward to /t/GROUP_CODE#organise
    O->>W: Sign in, then POST /api/become-admin
  else One-time link
    O->>W: Open /t/GROUP_CODE#admin/CODE and sign in
    O->>W: POST /api/become-admin/accept with the code
    W->>D: Use up the link, if it is for this person
  end
  W->>D: Add to admins
  W->>D: Mark this phone as an admin's
  O->>W: PUT /api/organise/... with header and cookie
  W->>D: Save the change
```

What each kind of access can read:

| Detail | Group link | Signed in and approved | Admin |
| --- | --- | --- | --- |
| Names, flight dates, times and airports, nights, stays, votes, deadlines | Yes | Yes | Yes |
| Which stay is chosen, who books it, how many it is booked for | Yes | Yes | Yes |
| Address, invitation link, check-in times, total paid, house note | No | Yes | Yes |
| Updates, the WhatsApp group's link, comments, expenses and payments | No | Yes | Yes |
| Who the admins are | Yes | Yes | Yes |
| What admins changed | No | No | Yes |
| Flight numbers, sleeping wish, note, checklist, ticket files | No | Own only | Everyone's |

Everyone in the starting plan is approved. Someone who adds their own name is not, until an admin approves them. Before that, they can save their own answers and tickets, but they cannot vote or see booking details, and they do not count towards beds, costs or votes.

More details:

- The site keeps the group code in the browser's local storage, so the bare address works on the next visit.
- A site needs `SETUP_PASSWORD` and `SESSION_SECRET`. The deploy script makes the second (`scripts/secret.mjs`) and never replaces it. `GROUP_CODE` and the owner's code are worked out from them, unless they are set, as on older copies. If one is missing, too short or still a "change me" placeholder, the Worker answers every request it handles with 503. The shortest lengths are in `worker/auth.ts`.
- Five wrong PINs lock a name for 15 minutes, then 1, 6 and 24 hours in later rounds. After 6 rounds, or 40 wrong PINs across all of a person's trips, a new phone needs a reset. A correct PIN starts again from the beginning.
- `trip_phone` holds a long random number and nothing else. The database keeps only a keyed hash of it, with the trips that phone may open and who it is on each.
- Resetting a PIN closes that place on that trip, on every phone. The one-time code lasts 48 hours and allows 10 tries, and works even while the name is locked. Whoever uses it gets a new profile with that one trip. The older profile keeps its PIN and its other trips, so an admin of one trip can never reach another.
- A PIN alone never makes someone an admin. The phone also needs the key from the `admins` table, which it gets from the owner's link or a one-time link. Removing someone ends it on every device, and adding them again does not bring it back.
- The code in a one-time admin link comes after the `#`, so it is not sent to the server or to link previews when the page is opened. The database keeps only a keyed hash. Links made by an admin stop working when that admin is removed.
- The `trip_owner` cookie lasts an hour and is signed over `ORGANISER_CODE`. It also lets its holder replace a PIN, because otherwise a lone admin who forgot theirs could never get back in.
- A phone stays signed in for 180 days after it was last used (`PHONE_LASTS` in `worker/phones.ts`). The server checks this too.
- A trip's group link can also be `/t/TRIP-SIGNATURE`. The signature is worked out from the trip's id and link version, so it is never stored. `GROUP_CODE` opens the first trip.

## Adding a ticket

The file is read and uploaded at the same time. Reading happens only in the browser. The original file is stored even if reading fails.

```mermaid
sequenceDiagram
  autonumber
  actor P as Person
  participant B as Browser
  participant W as Worker
  participant D as D1
  participant K as KV

  P->>B: Add a PDF or screenshot (10 MB at most)
  par Upload the original file
    B->>W: POST /api/tickets with the file
    W->>W: Check size and first bytes
    W->>D: Add a row if fewer than 4 tickets
    W->>K: Store the file with an expiry date
    W-->>B: Ticket id
  and Read it on the device
    B->>B: PDF with text: pdf.js
    B->>B: Scan or picture: Tesseract
    B->>B: Find flights in the text
  end
  B-->>P: Fill in the form
  P->>B: Check, correct, press Looks right
  B->>W: PUT /api/me/flights
  W->>W: Check the dates, times and airports again
  W->>D: Save the flights
```

| Stays on the device | Uploaded |
| --- | --- |
| The text found in the ticket | The original file, as soon as it is added |
| The cleaned-up picture used for reading | Date, time, flight number and airport, only after "Looks right" |
| The file's name | Whether the details came from a ticket or were typed |

- Tesseract, its English data and the pdf.js worker are part of the built site. Reading does not call another service.
- At most 5 pages of a PDF are read as text, or 2 pages if it is a scan.
- If a ticket disagrees with something the person typed, the form keeps both and asks them to choose.
- One case saves by itself: if a ticket shows a flight to Phuket and the person has already saved their room step, that checklist item is ticked straight away.

## Database

`migrations/` creates these tables. Dates are `YYYY-MM-DD` and times `HH:MM`, both local time where the trip is.

```mermaid
erDiagram
  trips ||--o{ members : "has"
  trips ||--o{ stops : "has"
  trips ||--o{ activity : "lists"
  profiles |o--o{ members : "is, on each trip"
  phones ||--o{ phone_members : "opens"
  members ||--o{ phone_members : "signed in on"
  members ||--o{ flights : "confirms"
  members ||--o{ nights : "answers"
  members ||--o| prefs : "has"
  members ||--o{ tickets : "adds"
  members ||--o{ votes : "casts"
  members |o--o{ stops : "books"
  members ||--o| admins : "may be"
  members ||--o| admin_invites : "may be invited by"
  stops ||--o{ stays : "offers"
  stays ||--o{ stay_rates : "lists"
  stays ||--o{ votes : "receives"
  trips ||--o{ updates : "has"
  stays ||--o{ comments : "gets"
  members |o--o{ comments : "writes"
  trips ||--o{ expenses : "has"
  expenses ||--o{ expense_shares : "is split into"
  members ||--o{ expense_shares : "owes"
  trips ||--o{ payments : "has"
  members ||--o{ payments : "pays or gets"
```

| Table | Holds |
| --- | --- |
| `trips` | The plan as JSON (`TripPlan` in `shared/itinerary.ts`), the deadlines, a version that goes up with each edit, and a version for the group link |
| `profiles` | One person: their name and the PIN they use, as a keyed hash |
| `members` | A person's place on one trip: name there, approval, starting plan, arrival choice, wrong-PIN count, reset code |
| `phones`, `phone_members` | Each signed-in phone, and the trips it can open. `admin_key` marks the ones where that person is an admin |
| `flights`, `nights`, `prefs`, `votes`, `tickets` | A member's answers |
| `stops` | What is decided for each place: "Plan for" number, chosen stay, who books, booking details |
| `stays`, `stay_rates` | Places to vote on, who added each one, who saw the price and when, and the listed price of each night |
| `admins`, `admin_invites`, `activity` | Who runs a trip, one-time links, and the newest 200 changes on each trip |
| `updates`, `comments` | News from admins, and what people say about each stay. A comment outlives its writer, without their name |
| `seen` | The newest update, and the newest comment on each stay, that a member has seen |
| `expenses`, `expense_shares` | What someone paid, in its own currency and in the one the group settles in, and what each person owes of it |
| `payments` | Money one person gave another, and whether they said it arrived |
| `ticks` | Which checklist items each member has done |
| `settings` | The latest exchange rate for each pair of currencies, in billionths |
| `old_*` | A copy of the answers from before a site could hold several trips. Nothing reads it. It is empty on a new site |

Every column is in `migrations/`, from `0005_trips.sql` on.

- **One site can hold several trips.** `worker/several.ts` lists, starts, copies, archives and deletes them. A trip opens with its group link, or on a phone that is signed in to it, so changing the link (`trips.link_version`) only stops newcomers. `GROUP_CODE` opens the first trip until its link is changed.
- **Joining the next trip.** A phone signed in to one trip can join another with the same profile. The site only tells that phone who it is signed in as.
- **Backups.** `shared/backup.ts` lists every column that goes in, and a test fails if a new column is in neither list. Restoring is one transaction into a site with no trips. People who had a PIN come back locked until an admin gives them a code.
- **Updates.** `scripts/update.mjs` compares a copy with the release it came from, and stops if a file was changed on both sides. `.github/workflows/update.yml` runs it by hand.
- **Archiving and deleting.** An archived trip refuses every change except signing in, resetting a PIN, opening it again and deleting it. A deleted trip closes at once and is erased 7 days later, with its ticket files, by a daily job (`triggers` in `wrangler.jsonc`) or when someone starts or deletes a trip.
- **Making and editing a trip.** `buildPlan` in `shared/plan.ts` turns the form into a plan or a list of problems. The browser uses it to show mistakes, and the Worker runs it again before saving. Two admins editing at once cannot overwrite each other: the second is told to reopen the form. A booked place can't be removed, and a currency can't change once amounts are typed in it.
- **Adding and editing stays.** `buildStay` in `shared/stay.ts` checks the form in the browser and again in the Worker. Links lose their tracking codes, and two links to one place count as the same. Nothing opens the link. `stays.revision` stops two people overwriting each other. `stays.changes` goes up when the price, beds or link change, and a vote remembers the number it was made at. A price is refused if the dates or currency changed while it was being typed.
- **Expenses.** `buildExpense` in `shared/ledger.ts` checks the form and splits the cost, in the browser and again in the Worker. The phone chooses the id, so sending an expense twice adds it once. `expenses.revision` stops two people overwriting each other. A cancelled expense or payment stays in the list with the name of whoever cancelled it. Someone who still counts in one can't be removed from the trip.
- **Booked stays are not stored as expenses.** They are worked out from the booking and everyone's nights each time, so they follow a change of plan.
- **Comments.** The trip only carries how many there are on each stay. The comments load when someone opens them. When an admin removes one, its text is erased.
- **Every query is limited to one trip.** `openTrip` in `worker/trips.ts` finds the trip from the group link, and every route gets it from there. An id from another trip gets the same answer as one that does not exist. `test/api/isolation.test.ts` checks this with two trips.
- The database itself refuses a vote by someone on one trip for a stay on another.
- `activity` copies names in, so it still makes sense after someone is removed.
- The `sheet_*` columns hold the plan you start with, from `seed/trip.json`. The site never changes them. People who add themselves have none.
- Ticket files are in KV under `ticket:<id>`. KV deletes them a week after the trip. The rows in `tickets` stay.
- Deleting a person deletes their flights, nights, preferences, votes and ticket rows. The admin route also deletes their files from KV.

## From answers to beds and costs

Nothing below is stored. The browser works it out from the trip data each time, with functions from `shared/`.

```mermaid
flowchart TD
  sheet["Starting plan<br/>members.sheet_*"] --> believed
  confirmed["Confirmed flights<br/>flights"] -->|"wins over the starting plan"| believed["Flights we believe<br/>currentFlight"]
  believed --> plan["Each person's nights<br/>planFor"]
  own["Night answers<br/>nights, arrival_choice"] -->|"win over flights"| plan
  plan --> heads["Beds per night<br/>headcounts"]
  start["Plan for<br/>stops.start_count"] --> heads
  rates["Listed prices<br/>stay_rates"] --> nightly["Cost of each night<br/>nightlyCosts"]
  quote["Real quote<br/>stays.quote_minor"] -->|"wins over listed prices"| nightly
  nightly --> each["Price each on a stay card<br/>stayCost"]
  heads --> each
  plan --> owed["What each person owes<br/>splitStay, sharePaid"]
  nightly --> owed
  paid["Total really paid<br/>stops.paid_minor"] -->|"wins once typed in"| owed
```

**Nights** (`shared/beds.ts`)

1. A person needs a bed from the night they land until the night before they leave.
2. Landing before 06:00 counts as the night before, so the room is ready.
3. A take-off before 06:00 raises a question: do you still want a bed that evening?
4. Landing in Bangkok on 14 October offers a choice: go straight to Pattaya, rest first, or sleep in Bangkok. Landing at 20:00 or later while the group is elsewhere needs an answer: a Bangkok bed or a late ride.
5. An answer for a night always beats what the flights say. If new flights change the nights, the person is asked to confirm again.

**Beds** (`headcounts`)

Only approved people count, here and in the costs and votes below.

An admin sets a "Plan for" number per city. It can differ from the starting plan, because it is a guess about people who have not replied. The gap shrinks as they reply. The result is never below the people confirmed, never above the people who could still come, and exact once everyone has replied. "Not sure" counts as needing a bed.

**Costs** (`shared/money.ts`, `shared/trip.ts`)

- A quote is spread over the nights in proportion to the listed prices, or evenly if any are missing.
- The price on a stay card is for someone who stays every night, using the bed counts above.
- What a person owes splits each night between the people sleeping there that night. The shares add up exactly to the total.
- A real total in rupees is first split evenly over the nights, then between people in the same way.

**Who owes whom** (`shared/ledger.ts`)

- `balances` adds up what each person paid, owes and has paid back. The total is always 0.
- `settleUp` pairs whoever owes most with whoever is owed most until nobody owes. That takes at most one payment fewer than there are people.
- An odd coin goes to a different person each time, decided by the expense's id.
- A payment counts once the person who got it says so. The Money tab also counts the ones still waiting, and says that it does.

**Votes** (`countVotes`)

Only approved people sleeping in a city count. Fewest "Not for me" comes first, then most "Love it", then most "Good". A tie has no leader. An admin makes the choice. Voting closes when the city is marked as booked.

## API routes

Every route needs a trip's group code in the `X-Trip-Code` header, except opening a ticket. "Signed in" and "Admin" mean on that trip, on that phone. The `trip_phone` cookie shows which phone it is.

| Method and path | Who may call it | What it does |
| --- | --- | --- |
| `GET /api/trip` | Group link | The whole trip, with private details removed as shown above |
| `POST /api/set-up` | Owner's cookie, on a site with no trip | Make the first trip and become its admin |
| `POST /api/claim` | Group link | Sign in, set a first PIN, use a reset code, or add a new name. With the owner's cookie, also replace a PIN |
| `POST /api/site/enter` | The setup password, 10 tries an hour for each network | Owner's cookie for an hour, and every trip's link |
| `GET /api/site` | Owner's cookie | Every trip's link |
| `GET /api/site/backup` | Owner's cookie | Everything except PINs, sign-ins and ticket files |
| `POST /api/site/restore` | Owner's cookie, on a site with no trips | Put a backup back |
| `GET /api/trips` | Any phone | The trips this phone is signed in to. Needs the header, with any value |
| `POST /api/trips/:id/undo-delete` | A phone where they are that trip's admin | Bring back a trip deleted in the last 7 days |
| `POST /api/new-trip` | Signed in and approved | Start a trip as its admin, with friends and stays from this one |
| `POST /api/join` | Group link, on a phone signed in to another trip | Join with the profile and PIN they already have |
| `PUT /api/me/pin` | Signed in | Change their own PIN and sign out their other phones |
| `POST /api/become-admin` | Signed in, with the owner's cookie | Become an admin |
| `POST /api/become-admin/accept` | Signed in as the invited person | Use up a one-time admin link |
| `POST /api/leave` | Group link | Sign out on this device |
| `PUT /api/me/flights` | Signed in | Save one or both flights |
| `PUT /api/me/nights` | Signed in | Save night answers and the arrival choice |
| `PUT /api/me/prefs` | Signed in | Save the sleeping wish, note and checklist |
| `PUT /api/me/vote` | Signed in, approved and sleeping in that city | Save a vote. Clearing one needs only a sign-in. Both stop once the city is booked |
| `POST /api/stays` | Signed in and approved | Add a place to stay. 5 each, unless they are an admin, and 30 on the list |
| `PUT /api/stays/:id` | Whoever added it, until it is picked, or an admin | Change it |
| `GET /api/stays/:id/comments` | Signed in and approved | The comments on a stay |
| `POST /api/stays/:id/comments` | Signed in and approved | Add one. 100 on each stay, and 2 seconds apart |
| `PUT /api/comments/:id` | Whoever asked, or an admin | Mark a question answered, or open again |
| `DELETE /api/comments/:id` | Whoever wrote it, or an admin | Delete it. When an admin does, the others see that they did |
| `PUT /api/me/seen` | Signed in and approved | Remember the newest update or comment they have seen |
| `GET /api/money` | Signed in and approved | Every expense and payment |
| `POST /api/expenses` | Signed in and approved | Add an expense, up to 300 on a trip |
| `PUT /api/expenses/:id` | Whoever added it or paid it | Change it |
| `DELETE /api/expenses/:id` | The same people, or an admin | Cancel it |
| `POST /api/payments` | Either of the two people | Record a payment. It counts at once if whoever got the money records it |
| `PUT /api/payments/:id` | Whoever got the money | Say it arrived |
| `DELETE /api/payments/:id` | Whoever got the money, an admin, or whoever paid until it is confirmed | Cancel it |
| `DELETE /api/stays/:id` | The same people, until someone else votes or comments on it | Delete it for good |
| `POST /api/tickets` | Signed in | Store a ticket file |
| `GET /api/tickets/:id` | Its owner or an admin, no header | Open a ticket. Everyone else gets 404 |
| `DELETE /api/tickets/:id` | Its owner | Delete a ticket and its file |
| `PUT /api/organise/stops/:city` | Admin | Set "Plan for", chosen stay, who books, booked count |
| `PUT /api/organise/booking/:city` | Admin | Save the booking details |
| `PUT /api/organise/going` | Admin | Take someone off a city, or put them back |
| `POST /api/organise/pin-reset` | Admin | Close someone's place on this trip on every phone, and return a one-time code |
| `POST /api/organise/approve` | Admin | Approve someone who added themselves |
| `DELETE /api/organise/people/:id` | Admin | Remove someone who is not in the starting plan |
| `PUT /api/organise/quote/:stayId` | Admin | Save or clear a real quote |
| `PUT /api/organise/stays/:id` | Admin | Take a stay off the list, or put it back |
| `PUT /api/organise/plan` | Admin | Save an edited trip. Returns who must check their nights again |
| `POST /api/organise/people` | Admin | Add a name for a friend to pick |
| `PUT /api/organise/dates` | Admin | Change the reply and booking deadlines |
| `POST /api/organise/admins` | Admin | Make a one-time admin link |
| `DELETE /api/organise/admins/:id` | Admin | Remove an admin. The last one stays |
| `POST /api/organise/link` | Admin | Change the group link |
| `PUT /api/organise/archive` | Admin | Archive the trip, or open it again |
| `POST /api/organise/delete` | Admin, with the trip's name | Delete the trip |
| `POST /api/organise/updates` | Admin | Post an update. The newest 30 are kept |
| `DELETE /api/organise/updates/:id` | Admin | Delete one |
| `PUT /api/organise/chat` | Admin | Save or clear the WhatsApp group's link |
| `GET /api/organise/activity` | Admin | The newest 50 lines of what admins changed |

Errors are JSON: `{ "error": "…", "fields": { … } }`. `fields` is there when a form box is wrong. Outside the API, `/o/:code` sets the owner's cookie, and `/` and `/t/:code` return the page.

## Where to change what

| To change | Look in |
| --- | --- |
| The demo's people, starting plan, stays and prices | `seed/trip.json` |
| A trip's name, places, dates, currencies and checklist | Nowhere in the code: open Organise, then "Edit the trip" |
| The demo trip's plan | `shared/demo.ts` |
| What the trip form allows, and the photos to pick from | `shared/plan.ts`, `src/screens/organise/TripForm.tsx`, `public/photos/`, credits in `src/lib/credits.ts` |
| What the stay form allows, limits, and how links are tidied and compared | `shared/stay.ts`, `src/screens/stays/EditStay.tsx`, `worker/stays.ts` |
| "Flights" or plain "travel" wording | `shared/travelWords.ts` |
| Bed rules, and the question for a first night away from the airport | `shared/beds.ts`, wording in `shared/reasons.ts` and `src/screens/joining/Cities.tsx` |
| How the ticket reader finds dates and flights | `shared/ticket.ts`, `findDates` and `tidy` in `shared/ticketMarks.ts` |
| Cost splitting and rounding | `shared/money.ts`, `sharePaid` in `shared/trip.ts` |
| Expenses: checks, splitting, balances and settling up | `shared/ledger.ts`, `src/screens/money/Money.tsx`, `src/lib/expenseForm.ts`, `worker/money.ts` |
| Updates and comments: limits, who may do what, how they look | `shared/talk.ts`, `worker/talk.ts`, `src/screens/trip/Updates.tsx`, `src/screens/stays/Comments.tsx` |
| Budget warning wording, vote order | `shared/trip.ts` |
| Currencies and exchange rate | `shared/money.ts`, `worker/rate.ts`, the `_minor` columns |
| How long phones stay signed in | `PHONE_LASTS` in `worker/phones.ts` |
| When ticket files are deleted | `ticketsDeletedOn` in `shared/itinerary.ts` |
| Ticket size and number, note length | `shared/api.ts` |
| PIN tries, lock times, reset codes, most people | Top of `worker/index.ts` and `worker/people.ts` |
| Shortest allowed codes and secret | `MIN_LENGTH` in `worker/auth.ts` |
| Title before the trip loads | `index.html` |
| Invitation, reminder, update and question messages, and the ready-made updates | `shared/message.ts` |
| Transfers, prices, places nearby, when to leave for the flight home | `src/lib/guide.ts`, `src/screens/stays/Booked.tsx` |
| How the checklist looks and saves | `Checklist` in `src/screens/trip/Trip.tsx`, `savePrefs` in `worker/index.ts`, the `ticks` table |
| Security headers | `worker/csp.ts`, `page` in `worker/index.ts`, `public/_headers` |

## Design decisions

| Decision | Reason given in the code |
| --- | --- |
| The group code travels in a header, not a cookie | Another website can then never make these calls for someone (`worker/index.ts`). |
| Tickets are the exception and use cookies | They open in a new tab, which cannot send the header (`worker/index.ts`). |
| Someone else's ticket gives the same 404 as a missing one | The answer does not reveal whether it exists (`worker/tickets.ts`). |
| A PIN try is used up before the PIN is checked | Sending many guesses at once does not help (`worker/index.ts`). |
| Booking details wait for approval | Anyone with the link can add a name (`worker/db.ts`). |
| At most 5 people can wait for approval | Made-up names cannot fill the list (`worker/index.ts`). |
| A reset code ignores PIN lockouts | Nobody can keep the owner out by guessing (`worker/index.ts`). |
| PINs are stored as an HMAC with the server's secret | The stored value is useless without that secret (`worker/auth.ts`). |
| A missing or short secret closes the site | A missing code must never match an empty one, and short codes could be guessed (`worker/index.ts`, `worker/auth.ts`). |
| Request logs are off and pages send no referrer | Addresses contain the group code (`wrangler.jsonc`, `worker/index.ts`). |
| Tickets are read on the device, and the reader loads only when needed | Nothing is sent anywhere for reading, and the libraries are large (`src/lib/readTicket.ts`). |
| The reader leaves a field empty when in doubt | Tickets have no common layout, and the person confirms the result (`shared/ticket.ts`). |
| File type comes from the first bytes | The name and the browser's claim are not trusted (`worker/tickets.ts`). |
| Dates and times are never converted | They stay exactly as printed on the ticket (`shared/types.ts`). |
| Money is a whole number of the smallest coin | Shares can then add up exactly to the total (`shared/money.ts`). |
| The starting plan is kept apart from confirmed flights | It is never overwritten (`migrations/0001_init.sql`), so bed counts can compare the two. |
