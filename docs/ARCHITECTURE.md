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
  fx["api.frankfurter.dev<br/>baht to rupee rate"]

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
- The exchange rate is fetched in the background after someone loads the trip. If that fails, the last known rate stays in use.

## Requests and access

Access adds up: the group link, then a name and PIN, then being an admin on this device. The owner's link is only for making the first admin, or getting back in.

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
    W-->>F: Signed cookie trip_me
  else Name is claimed
    W->>D: Use up one of 5 tries, then compare
    W-->>F: Cookie, or 403, or 423 when locked
  else PIN was reset
    F->>W: Also send an admin's one-time code
    W->>D: Check the code, store the new PIN
    W-->>F: Signed cookie trip_me
  else Name is new
    W->>D: Add the person, waiting for approval
    W-->>F: Signed cookie trip_me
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
  W-->>O: Signed cookie trip_admin
  O->>W: PUT /api/organise/... with header and cookie
  W->>D: Save the change
```

What each kind of access can read:

| Detail | Group link | Signed in and approved | Admin |
| --- | --- | --- | --- |
| Names, flight dates, times and airports, nights, stays, votes, deadlines | Yes | Yes | Yes |
| Which stay is chosen, who books it, how many it is booked for | Yes | Yes | Yes |
| Address, invitation link, check-in times, total paid, house note | No | Yes | Yes |
| Who the admins are | Yes | Yes | Yes |
| What admins changed | No | No | Yes |
| Flight numbers, sleeping wish, note, checklist, ticket files | No | Own only | Everyone's |

Everyone in the starting plan is approved. Someone who adds their own name is not, until an admin approves them. Before that, they can save their own answers and tickets, but they cannot vote or see booking details, and they do not count towards beds, costs or votes.

More details:

- The site keeps the group code in the browser's local storage, so the bare address works on the next visit.
- If any of the three secrets is missing, too short or still a "change me" placeholder, the Worker answers every request it handles with 503. The shortest lengths are in `worker/auth.ts`.
- Five wrong PINs lock a name for 15 minutes, then 1, 6 and 24 hours in later rounds. A correct PIN starts again from the beginning.
- Resetting a PIN raises the person's `session_version`, so cookies with the old version stop working. The one-time code lasts 48 hours and allows 10 tries. It works even while the name is locked.
- An admin needs two cookies: `trip_me` and a `trip_admin` for the same person. A PIN gives only the first. `trip_admin` holds a random key from the `admins` table, so removing someone ends it on every device, and adding them again does not bring it back.
- The code in a one-time admin link comes after the `#`, so it is not sent to the server or to link previews when the page is opened. The database keeps only a keyed hash. Links made by an admin stop working when that admin is removed.
- The `trip_owner` cookie lasts an hour and is signed over `ORGANISER_CODE`. It also lets its holder replace a PIN, because otherwise a lone admin who forgot theirs could never get back in.
- Sign-in cookies last until the fixed date `SESSION_ENDS` in `worker/auth.ts`. The end date is signed into the cookie. After it, nobody can stay signed in.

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

`migrations/` creates these tables. Dates are `YYYY-MM-DD` and times `HH:MM`, both Thai local time.

```mermaid
erDiagram
  people ||--o{ flights : "confirms"
  people ||--o{ nights : "answers"
  people ||--o| prefs : "has"
  people ||--o{ tickets : "adds"
  people ||--o{ votes : "casts"
  people |o--o{ stops : "books"
  stays ||--o{ votes : "receives"
  people ||--o| admins : "may be"
  people ||--o| admin_invites : "may be invited by"
  stays ||--o{ stay_rates : "lists"
  stays |o--o{ stops : "is chosen for"

  people {
    text id PK
    text name UK
    int position
    text sheet_land_date
    text sheet_land_time
    text sheet_leave_date
    text sheet_leave_time
    text pin_mac
    int pin_fails
    int locked_until
    int session_version
    text arrival_choice
    int nights_confirmed
    int approved
    int lock_level
    text reset_mac
    int reset_expires
    int reset_fails
  }
  flights {
    text person_id PK, FK
    text leg PK "in or out"
    text date
    text time
    text flight_no
    text airport
    text source "typed or ticket"
  }
  nights {
    text person_id PK, FK
    text night PK
    text answer "in, maybe or out"
    text set_by "self or organiser"
  }
  prefs {
    text person_id PK, FK
    text sharing "double, own-bed or own-room"
    text note
    int passport
    int visa
    int phuket_flight
    int arrival_card
  }
  tickets {
    text id PK
    text person_id FK
    text mime
    int bytes
    int added_at
  }
  stays {
    text id PK
    text city
    int position
    text name
    text area
    text url
    int sleeps
    int double_beds
    int single_beds
    text bed_note
    int min_nights
    text checked_on
    text good_to_know "JSON list"
    text watch_out "JSON list"
    int quote_satang
  }
  stay_rates {
    text stay_id PK, FK
    text night PK
    int amount_satang
  }
  stops {
    text city PK
    int start_count
    text booked_by FK
    text chosen_stay_id FK
    int booked_count
    int paid_paise
    text join_url
    text address
    text check_in
    text check_out
    text house_note
  }
  votes {
    text person_id PK, FK
    text stay_id PK, FK
    text value "love, happy or no"
  }
  admins {
    text person_id PK, FK
    text key "part of the admin cookie"
    int added_at
  }
  admin_invites {
    text person_id PK, FK
    text mac UK "keyed hash of the link's code"
    text made_by FK
    int expires
  }
  activity {
    int id PK
    int at
    text who
    text what
  }
  settings {
    text key PK
    text value
  }
```

- `activity` stands alone too. It copies names in, so it still makes sense after someone is removed, and keeps the newest 200 lines.
- `settings` stands alone. It holds `reply_by`, `book_by` and `rate`.
- The `sheet_*` columns hold the plan you start with, from `seed/trip.json`. The site never changes them. People who add themselves have none.
- Ticket files are in KV under `ticket:<id>`. KV deletes them on the date set in `worker/tickets.ts`. The rows in `tickets` stay.
- Deleting a person deletes their flights, nights, preferences, votes and ticket rows. The admin route also deletes their files from KV.

## From answers to beds and costs

Nothing below is stored. The browser works it out from the trip data each time, with functions from `shared/`.

```mermaid
flowchart TD
  sheet["Starting plan<br/>people.sheet_*"] --> believed
  confirmed["Confirmed flights<br/>flights"] -->|"wins over the starting plan"| believed["Flights we believe<br/>currentFlight"]
  believed --> plan["Each person's nights<br/>planFor"]
  own["Night answers<br/>nights, arrival_choice"] -->|"win over flights"| plan
  plan --> heads["Beds per night<br/>headcounts"]
  start["Plan for<br/>stops.start_count"] --> heads
  rates["Listed prices<br/>stay_rates"] --> nightly["Cost of each night<br/>nightlyCosts"]
  quote["Real quote<br/>stays.quote_satang"] -->|"wins over listed prices"| nightly
  nightly --> each["Price each on a stay card<br/>stayCost"]
  heads --> each
  plan --> owed["What each person owes<br/>splitStay, sharePaid"]
  nightly --> owed
  paid["Total really paid<br/>stops.paid_paise"] -->|"wins once typed in"| owed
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

**Votes** (`countVotes`)

Only approved people sleeping in a city count. Fewest "Not for me" comes first, then most "Love it", then most "Good". A tie has no leader. An admin makes the choice. Voting closes when the city is marked as booked.

## API routes

Every route needs the group code in the `X-Trip-Code` header, except opening a ticket. "Signed in" means a valid `trip_me` cookie. "Admin" also needs a valid `trip_admin` cookie.

| Method and path | Who may call it | What it does |
| --- | --- | --- |
| `GET /api/trip` | Group link | The whole trip, with private details removed as shown above |
| `POST /api/claim` | Group link | Sign in, set a first PIN, use a reset code, or add a new name. With the owner's cookie, also replace a PIN |
| `POST /api/become-admin` | Signed in, with the owner's cookie | Become an admin |
| `POST /api/become-admin/accept` | Signed in as the invited person | Use up a one-time admin link |
| `POST /api/leave` | Group link | Sign out on this device |
| `PUT /api/me/flights` | Signed in | Save one or both flights |
| `PUT /api/me/nights` | Signed in | Save night answers and the arrival choice |
| `PUT /api/me/prefs` | Signed in | Save the sleeping wish, note and checklist |
| `PUT /api/me/vote` | Signed in, approved and sleeping in that city | Save a vote. Clearing one needs only a sign-in. Both stop once the city is booked |
| `POST /api/tickets` | Signed in | Store a ticket file |
| `GET /api/tickets/:id` | Its owner or an admin, no header | Open a ticket. Everyone else gets 404 |
| `DELETE /api/tickets/:id` | Its owner | Delete a ticket and its file |
| `PUT /api/organise/stops/:city` | Admin | Set "Plan for", chosen stay, who books, booked count |
| `PUT /api/organise/booking/:city` | Admin | Save the booking details |
| `PUT /api/organise/going` | Admin | Take someone off a city, or put them back |
| `POST /api/organise/pin-reset` | Admin | Clear a PIN, end that person's sessions and return a one-time code |
| `POST /api/organise/approve` | Admin | Approve someone who added themselves |
| `DELETE /api/organise/people/:id` | Admin | Remove someone who is not in the starting plan |
| `PUT /api/organise/quote/:stayId` | Admin | Save or clear a real quote |
| `PUT /api/organise/dates` | Admin | Change the reply and booking deadlines |
| `POST /api/organise/admins` | Admin | Make a one-time admin link |
| `DELETE /api/organise/admins/:id` | Admin | Remove an admin. The last one stays |
| `GET /api/organise/activity` | Admin | The newest 50 lines of what admins changed |

Errors are JSON: `{ "error": "…", "fields": { … } }`. `fields` is there when a form box is wrong. Outside the API, `/o/:code` sets the owner's cookie, and `/` and `/t/:code` return the page.

## Where to change what

| To change | Look in |
| --- | --- |
| People, starting plan, stays, listed prices, first deadlines | `seed/trip.json` |
| Dates and order of the cities, group flight, accepted flight dates, airports | `shared/itinerary.ts` |
| The set of cities | `CityId` in `shared/types.ts`, `CITIES` in `worker/index.ts`, a new migration for the `CHECK` rules on `stays` and `stops`, photos in `public/photos/` |
| Bed rules, and the 14 October arrival question | `shared/beds.ts`, wording in `shared/reasons.ts` and `src/steps/Cities.tsx` |
| Which dates and months the ticket reader accepts | `WINDOW` and the one-line format in `shared/ticket.ts`, `findDates` and `tidy` in `shared/ticketMarks.ts` |
| Cost splitting and rounding | `shared/money.ts`, `sharePaid` in `shared/trip.ts` |
| Budget warning, vote order, "leave Patong by" time | `shared/trip.ts` |
| Currencies and exchange rate | `shared/money.ts`, `worker/rate.ts`, the `_satang` and `_paise` columns |
| When sign-ins end | `SESSION_ENDS` in `worker/auth.ts` |
| When ticket files are deleted | `TICKETS_EXPIRE` in `worker/tickets.ts`, and the footer in `src/screens/Trip.tsx` |
| Ticket size and number, note length | `shared/api.ts` |
| PIN tries, lock times, reset codes, most people | Top of `worker/index.ts` |
| Shortest allowed codes and secret | `MIN_LENGTH` in `worker/auth.ts` |
| Titles and dates written as text | `index.html`, `src/screens/Trip.tsx`, `Cover.tsx`, `Organise.tsx`, `WhosWhere.tsx`, and the date message in `shared/trip.ts` |
| Invitation and reminder messages | `shared/message.ts` |
| Transfers, prices and places nearby | `src/lib/guide.ts`, `src/screens/Booked.tsx` |
| Checklist | `Checklist` in `src/screens/Trip.tsx`, `Prefs` in `shared/api.ts`, `savePrefs` in `worker/index.ts`, the `prefs` table |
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
| Money is whole satang or paise | Shares can then add up exactly to the total (`shared/money.ts`). |
| The starting plan is kept apart from confirmed flights | It is never overwritten (`migrations/0001_init.sql`), so bed counts can compare the two. |
