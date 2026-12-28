# TripBunks

TripBunks is an open-source, self-hosted group trip planner. Friends or family confirm their flights and nights, add their tickets, vote on where to stay and share what the trip costs. It is for the person organising the trip, who wants to know how many beds to book in each city and what each person owes, and who is happy to host a small site on their own Cloudflare account.

<p>
  <img src="docs/images/cover.jpg" width="32%" alt="The opening page, where friends pick their name" />
  <img src="docs/images/who.jpg" width="32%" alt="Who's where: a calendar of each person's nights in each city" />
  <img src="docs/images/stays.jpg" width="32%" alt="A stay with its beds and the group's votes" />
</p>

![The Organise page: who is ready, beds needed in each city, and a reminder ready for WhatsApp](docs/images/organise.jpg)

*Everyone and every stay in these pictures is made up.*

**You run it yourself.** Each group puts its own copy in its own Cloudflare account. There is no shared website to sign up to, and the people who maintain this project never receive or store your data.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/prasoonparihar/tripbunks)

Put your own copy online. [Read the seven steps first](docs/SELF-HOSTING.md#the-quick-way-one-button).

## Common questions

**Is it ready to use?** Mostly. You make your trip on the site, with your own name, places, dates, currencies and checklist, and no code. Putting it online takes the button above, a free Cloudflare account and a GitHub account.

**Can an AI assistant set it up for me?** It can do most of the typing. Open a coding agent that can run commands, such as Claude Code, Codex or Cursor, and paste this:

> Set up https://github.com/prasoonparihar/tripbunks for my group. Read AGENTS.md first. Try it on my computer, then help me put it online. Ask me before you create, deploy or delete anything.

You still make the Cloudflare account, sign in and choose a password yourself. The Deploy button above needs no assistant and no terminal.

**How is it different from Splitwise, Wanderlog or TREK?** It does a smaller job: it turns everyone's flights into beds needed per night and a fair share for each person, and friends need no account. It also tracks shared expenses, with the booked stays already in them. For splitting bills without a trip to plan, use Splitwise. For maps and full itineraries, use Wanderlog, or [TREK](https://github.com/liketrek/TREK) if you want to host it yourself. [More comparisons](docs/product.md#how-it-compares).

**Can I use parts of the code in my own project?** Yes. [docs/REUSE.md](docs/REUSE.md) lists the parts that work on their own, such as exact cost splitting and reading flight tickets, with tested examples.

**Where does our data live, and who can see it?** In the database and file store of the Cloudflare account that you set up. People with the group link see names, travel times, nights and votes. People an admin has approved also see booking details, updates, comments and shared expenses. Admins see everything, including tickets. Whoever controls the Cloudflare account can also reach everything. [Links and PINs](#links-and-pins) has the details.

**What does it cost?** The software is free. A small group should fit in Cloudflare's free plan, which includes [100,000 Worker requests a day](https://developers.cloudflare.com/workers/platform/limits/), [5 GB of D1 storage](https://developers.cloudflare.com/d1/platform/pricing/) and [1 GB of KV storage](https://developers.cloudflare.com/kv/platform/pricing/). The [self-hosting guide](docs/SELF-HOSTING.md#what-it-costs) lists the other limits, checked on 27 December 2026.

**Can I run it only on my own computer?** Yes, to try it or to change the code. The answers then stay on your computer, but `localhost` links open only there. For a link that works on your friends' phones, put your copy online with the [self-hosting guide](docs/SELF-HOSTING.md).

**Do my friends need an app or an account?** No. They open the link in a phone browser, pick their name and choose a 4-digit PIN. Only the person who hosts the site needs a Cloudflare account.

## What it does

**For everyone on the trip**

- Open the group's link, pick your name (or add yourself for an admin to approve) and set a 4-digit PIN.
- Add a ticket as a PDF or a screenshot. Your browser reads the flight details and fills in the form for you to check. You can also type them.
- Confirm which cities or nights you are joining. The first answer is worked out from your flights.
- Say how you like to sleep, and leave a note that only the admins see.
- See who lands, leaves and sleeps where, day by day.
- Add a place to stay from an Airbnb, Booking.com or any other link. You type in the beds and price, and everyone sees who added it.
- Compare stays by price per person, beds and warnings, then vote "Love it", "Good" or "Not for me". If the price or beds change later, you are asked to check your vote.
- Once a stay is booked, see its address, check-in times, invitation link and your share of the cost.
- Ask a question or comment on a stay, and mark a question answered. A question can go to WhatsApp with a link to the right place.
- Read the admins' updates on the Trip tab, and open the WhatsApp group from there.
- Add what you paid for the group, in any of 34 currencies, split equally, by shares or by exact amounts. Booked stays are included by themselves.
- See what you owe or get back, and a short list of payments that settles everything. When you say you have paid, the other person confirms it. Download it all as a spreadsheet.
- See all your trips in one list, with one PIN for them. Join the next one with a tap.
- Start your own trip on the same site once you are approved on one. You become its admin.
- Tick off the trip's checklist, such as passport, visa or insurance.

**For admins**

- Whoever sets up the trip is the first admin, like the person who starts a WhatsApp group. Add or remove others with a one-time link.
- See who changed what.
- See who has not finished, with a message ready to copy or send on WhatsApp.
- Post an update, written yourself or from a ready-made one, then send it to your group chat with one more tap.
- See beds needed per night: confirmed, not sure and no reply yet.
- Edit any stay, or take it off the list and put it back with its votes.
- Choose a stay, type in real quotes, mark it as booked and add the booking details.
- See what each person owes, in the currency stays are priced in and the one you settle up in.
- Make and edit the trip: name, dates, places, currencies, budget, a journey you make together and the checklist. The form says who will be asked to check their nights again.
- If you host the site: download a backup of every trip, and restore it into an empty copy.
- Copy a trip with its places, checklist, friends and stays. Nobody's answers, prices or bookings are copied.
- Change the group link if it leaks. Archive a trip when it is over, or delete it, with 7 days to undo that.
- Add friends' names for them to pick.
- Open everyone's tickets, approve or remove people who added themselves, take someone off a city, reset a PIN and change the deadlines.

The site does not book anything, take payments or send messages.

## How it works

One Cloudflare Worker serves the page and a small JSON API. Answers are stored in D1 (Cloudflare's SQLite database). Ticket files are stored in KV (its key-value store). The rules for beds, costs and votes are plain TypeScript functions in `shared/`, used by both the browser and the Worker.

```mermaid
flowchart LR
  phone["Phone or laptop<br/>React site, reads tickets"] -->|"page and API"| worker["Cloudflare Worker<br/>worker/"]
  worker -->|"answers"| d1[("D1 database")]
  worker -->|"ticket files"| kv[("KV store")]
  worker -->|"exchange rate"| fx["frankfurter.dev"]
```

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) has the full picture: access, tickets, tables, API routes and where to change what.

## Quick start

You need Node 22.19 or later in the 22 line, or Node 24. You do not need a Cloudflare account to run it locally.

```sh
git clone https://github.com/prasoonparihar/tripbunks.git
cd tripbunks
npm ci
npm start
```

`npm start` makes random link codes for your computer in `.dev.vars` (which Git ignores), sets up a local database with the demo trip, and prints two links: one for the site's owner and one for the group. Open the owner's link first, pick any demo name, choose a PIN and become the first admin. Until then, the group link says the trip isn't ready. The demo people and stays are made up.

`npm start` builds the pages once. To see page edits straight away, leave it running and start `npm run dev:pages` in a second terminal, then open the group link on port 5198 instead of 5199.

| Command | What it does |
| --- | --- |
| `npm run check` | Generates the Worker types, then type-checks everything |
| `npm test` | Runs the unit and API tests |
| `npm run e2e` | Builds the site and runs the browser tests |
| `npm run build` | Builds the pages into `dist` |

To put it online for your group, follow [docs/SELF-HOSTING.md](docs/SELF-HOSTING.md).

## What is where

```text
src/            The site (React)
  screens/      One folder for each part: joining, trip, stays, money, organise
  lib/          What the screens share: API calls, form logic, ticket reading
worker/         The API on Cloudflare: access checks, saving, ticket files
shared/         The rules both sides use: beds, costs, votes, expenses
migrations/     Database tables, in order. Released files never change
seed/           The made-up demo trip
public/         Photos and other files served as they are
test/           unit, api and e2e (browser) tests
scripts/        Start, deploy, update and screenshot helpers
examples/       Small programs that reuse parts of shared/
docs/           Hosting guide, architecture, reuse guide and product notes
skills/         Instructions for AI coding assistants
pages/          Settings for Cloudflare Pages, only if you use that
```

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#where-to-change-what) says which file to open for each kind of change.

## Links and PINs

There are no accounts, emails or passwords. There is a secret link for each trip, a PIN each, a setup password for whoever hosts the site, and one-time links for admins.

| | How it works | What it allows |
| --- | --- | --- |
| **Group link** `/t/<code>` | Each trip has its own. The browser remembers the code and sends it with API calls. An admin can change it, which stops newcomers but not people who are signed in. | See names, travel times, nights, stays and votes. Pick a name. |
| **Name and PIN** | The first person to pick a name sets its PIN. A cookie keeps them signed in. | Change your own answers. See booking details, updates, comments and expenses, and your own flight numbers, note and tickets. Someone who added their own name needs an admin's approval before they can vote or see any of the first four. |
| **Setup password** at `/#site` | For whoever hosts the site. It works for an hour after you type it. Older copies have an owner's link instead. | Sign in, then become an admin. If you forgot your PIN, choose a new one. It shows nothing by itself. |
| **Admin link** | An admin makes it for one named person. It works once, for 48 hours, and only when that person is signed in. | Become an admin on that device: see everyone's details and tickets, and use the Organise tab. |

- Five wrong PINs lock a name for 15 minutes. Further rounds lock it for 1 hour, 6 hours, then 24 hours. After six rounds in a row, or 40 wrong PINs across someone's trips, only an admin can open it on a new phone.
- You can change your own PIN at the bottom of the Trip tab. It signs out your other phones.
- To reset a PIN, an admin gets a one-time code to pass on. It lasts 48 hours. The answers stay.
- Until a new name is approved, it does not count towards beds, costs or votes.
- Anyone with the group link can take a name that nobody has claimed yet, so share it only with the group.
- PINs are stored as a keyed hash, not as typed.
- When you add a ticket, the original file is uploaded and stored. Only the person who added it and the admins can open it through the site. Whoever runs the Cloudflare account can also reach it.

A PIN is a light lock between friends, not a full account. Read [SECURITY.md](SECURITY.md) before you put real travel details on a site.

## Limits

- **Up to 10 open trips** on one site, and 50 with archived ones.
- **Two PINs after a reset.** If an admin resets your PIN on one trip, you have a separate PIN for that trip from then on.
- **Stay details are typed by hand.** The site never opens the links, because booking sites don't allow it. Prices are what someone saw on a date, not live prices, and the picture is of the place, not the stay.
- **Up to 30 stays,** with 5 from each person who isn't an admin.
- **Twelve photos to choose from.** You can't upload your own yet.
- **Transfer times, places nearby and emergency numbers** are only there for the demo's places.
- **The site records payments. It never moves money.** Balances are in one currency for each trip, and the exchange rate is fixed when an expense is saved. You can type what your bank really took instead.
- **Up to 300 expenses and 300 payments** on a trip, 100 comments on a stay, and the newest 30 updates.
- **No notifications.** People see new updates and comments when they open the site.
- **Up to 8 places and 30 nights,** and 34 currencies.
- **Up to 20 people.** People can add themselves until the list reaches 20, with at most 5 waiting for approval. Each person can store 4 tickets of up to 10 MB.
- **Ticket reading can miss details.** It leaves fields empty when unsure, and the person always checks the result. Screenshots are read in English only.
- **One kind of admin.** All admins have the same powers. Anyone with the setup password can become one.

## Contributing

Bug reports, fixes and work on the limits above are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately, as [SECURITY.md](SECURITY.md) explains. The product notes are in [docs/product.md](docs/product.md).

## Licence and photo credits

The code is under the [MIT licence](LICENSE). **The photos are not.** They keep their own licences:

| Photos in `public/photos/` | Source | Licence |
| --- | --- | --- |
| `bangkok-*` | Pexels | [Pexels licence](https://www.pexels.com/license/) |
| `phuket-*` (they show Phi Phi) | Pexels | [Pexels licence](https://www.pexels.com/license/) |
| `pattaya-*` | [PattayaPatrol on Wikimedia Commons](https://commons.wikimedia.org/wiki/File:DFC_5135_Golden-hour_silhouettes_palm_trees_framing_a_tranquil_Pattaya_sunset_over_the_Gulf_of_Thailand.jpg), cropped | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `coast-road-*` | [Benjamin Punzalan](https://commons.wikimedia.org/wiki/File:Flight_Over_Sea_Cliff_Bridge_(Unsplash).jpg) | CC0 |
| `lake-*` | [Braxton Stuntz](https://commons.wikimedia.org/wiki/File:Ripples_on_a_mountain_lake_(Unsplash).jpg) | CC0 |
| `hills-*` | [Andrew Coelho](https://commons.wikimedia.org/wiki/File:Lush_green_pine_forest_(Unsplash).jpg) | CC0 |
| `mountain-road-*` | [Mark Basarab](https://commons.wikimedia.org/wiki/File:Road_along_steep_mountains_(Unsplash).jpg) | CC0 |
| `snow-*` | [Dan Paul](https://commons.wikimedia.org/wiki/File:Fir_trees_in_the_cold_snow_(Unsplash).jpg) | CC0 |
| `cabin-*` | [Dawid Zawiła](https://commons.wikimedia.org/wiki/File:Shack_at_sunset_(Unsplash).jpg) | CC0 |
| `fields-*` | [Joseph Barrientos](https://commons.wikimedia.org/wiki/File:Countryside_sunset_(Unsplash).jpg) | CC0 |
| `desert-*` | [Keith Hardy](https://commons.wikimedia.org/wiki/File:Hiking_Through_Sand_Dunes_(Unsplash).jpg) | CC0 |
| `old-town-*` | [Ostap Senyuk](https://commons.wikimedia.org/wiki/File:Krakow_Old_Town_(Unsplash).jpg) | CC0 |

The [CC0](https://creativecommons.org/publicdomain/zero/1.0/) photos were released on Unsplash and are kept on Wikimedia Commons. They are cropped here.

If you reuse the Pattaya photo, keep the credit and share your version under the same licence.
