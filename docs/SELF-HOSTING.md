# Host it yourself

This guide takes you from a new Cloudflare account to a private site for your group.

Your copy belongs to you. The answers and tickets are stored in your Cloudflare account, and this project's maintainers have no access to them. That also makes you responsible for them: keep the account safe, and [delete everything](#delete-the-whole-site-not-tested) after the trip.

## The quick way: one button

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/prasoonparihar/tripbunks)

You need a free Cloudflare account and a GitHub account, but no terminal. We tested this on 27 December 2026, on an existing Cloudflare account. The build took under a minute.

1. Press the button and sign in to Cloudflare. If you have just made the account and end up somewhere else, press the button again.
2. Connect GitHub when asked. If you land on "Select a repository" afterwards, press the button on this page again.
3. Tick **Create private Git repository**. It is off at first.
4. Choose a project name. It becomes part of your site's address. Give the database and the KV namespace the same name, and leave both on "Create new".
5. Under `SETUP_PASSWORD`, replace what is there with a password of 12 characters or more, and save it in a password manager.
6. Leave the commands as they are, and press **Deploy**.
7. When the build is done, open the site and go to [step 8](#8-check-it-then-send-the-link).

The rest of this guide is the way with a terminal. Skip to step 8 if you used the button.

**What has been tested.** The local steps were run on a Mac with Node 24 and npm 11. Steps marked **(not tested)** need a real Cloudflare account. They were written from the code, Wrangler's help and Cloudflare's documentation, but not run for this guide.

Before you start:

- The cities and dates are set in code. If your trip is not Bangkok, Pattaya and Phuket on 13 to 19 October 2027, change the code first. See [where to change what](ARCHITECTURE.md#where-to-change-what).
- Read [SECURITY.md](../SECURITY.md). You will be holding other people's travel details.
- Your copy will contain real names and database ids. Keep it on your computer or in a private repository. Do not push it to a public fork.

## On your computer, or online?

| | On your computer | Online, in your Cloudflare account |
| --- | --- | --- |
| Good for | Trying it, changing the code, checking your own people and stays | The real trip |
| Who can open it | Only you, on that computer | Anyone you send the link to, on any phone |
| Address | `http://localhost:5199/…` | `https://NAME.YOUR-ACCOUNT.workers.dev/…` |
| Where the data is | The `.wrangler` folder in the project | D1 and KV in your account |
| When it works | While `npm start` is running | All the time |
| Cloudflare account | Not needed | Needed, for the host only |

The two are separate. Answers you type locally do not move to the live site. This guide does not cover opening your own computer to the internet.

Friends never need an app or an account. They open the link in a browser and choose a PIN.

## Who can see the data

| Who | What they can see |
| --- | --- |
| Someone with the group link | Names, travel dates and times, nights, stays and votes |
| Someone signed in and approved | The above, booking details, updates, comments, everyone's expenses and payments, and their own flight numbers, note and tickets |
| Admins | Everything on the site, including all tickets |
| Anyone with the setup password | Every trip's name and link, and a backup of everything except PINs and ticket files. They can make themselves an admin |
| Whoever controls the Cloudflare account | Everything stored, except the PINs themselves, which are kept as a keyed hash |
| This project's maintainers | Nothing |

Cloudflare stores the data for you, so its own terms apply. The only other service the site's server contacts is `api.frankfurter.dev`, for the exchange rate. That request contains no trip details.

## What it costs

A small group should fit in Cloudflare's free plan. These were the limits in Cloudflare's documentation on 27 December 2026. Check the links, because they change.

| Service | Free plan | Source |
| --- | --- | --- |
| Worker requests | 100,000 a day, 10 ms of CPU time each | [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) |
| D1 | 5 million rows read and 100,000 written a day, 500 MB per database, 5 GB in all | [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) |
| KV | 100,000 reads, 1,000 writes and 1,000 deletes a day, 1 GB stored | [KV pricing](https://developers.cloudflare.com/kv/platform/pricing/) |

Each open page asks for the trip every 20 seconds, which is 180 requests an hour. Requests for scripts and photos do not count.

## 1. Get it running on your computer

Follow the [quick start](../README.md#quick-start) until the demo works. Then sign in to Cloudflare **(not tested)**:

1. Create a free account at <https://dash.cloudflare.com/sign-up> and confirm your email address.
2. Run `npx wrangler login` and approve it in the browser.

Run every command below from the project folder.

## 2. Create the database and the ticket store (not tested)

```sh
npx wrangler d1 create tripbunks
npx wrangler kv namespace create TICKETS
```

Each command prints an id. If Wrangler offers to edit the configuration for you, say no.

## 3. Put the ids in place

In `wrangler.jsonc`, replace the two ids made of zeros:

| Setting | With |
| --- | --- |
| `database_id` | The id from `d1 create` |
| `id` under `kv_namespaces` | The id from `kv namespace create` |

If you gave the database another name, change `database_name` too. Change `name` if you want a different address. It becomes `https://NAME.YOUR-ACCOUNT.workers.dev`.

## 4. Choose how to start

**Make the trip on the site (simplest).** Skip step 5 and do not run `npm run seed:live`. You fill in a form after deploying. Then anyone you approve can add places to stay on the Stays tab.

**Load it from files.** Do this if you already have a long list of people and stays. Follow step 5.

Stored tickets are deleted a week after the last day. A phone stays signed in for 180 days after it was last used.

## 5. Only if you load from files: add your people and stays

Put your places and dates in `shared/demo.ts`, and the rest in `seed/trip.json`. Both hold the demo trip until you change them. After loading, admins can edit the trip and the stays on the site.

| Field in `seed/trip.json` | What to put there |
| --- | --- |
| `replyBy`, `bookBy` | Deadlines. An admin can change them later on the site. |
| `rate` | The first exchange rate: `from`, `to`, the `date`, and `e9`, which is the rate in billionths (2.7394 is `2739400000`). It is refreshed after the first visit. |
| `people[].id` | A short, unique id in lower-case letters. |
| `people[].name` | The name everyone sees, 24 characters at most. |
| `people[].land`, `leave` | The flight date and local time you expect. Use `null` for an unknown time. |
| `people[].ticket` | Optional confirmed flights. Leave it out if you want people to confirm for themselves. |
| `stops` | The number of beds to plan for in each place. List the same places as `shared/demo.ts`. |
| `stays` | Your options. `prices` is the listed price per night by date. Use `{}` if you do not know it. |

People can also add themselves on the site, so the list does not have to be complete. You then approve them in the Organise tab. Someone from this file can be taken off a place on the site, but not removed. That needs a [database command](#remove-someone-who-was-in-the-seed-file).

Check the result locally. This deletes only the local database:

```sh
rm -rf .wrangler/state
npm run db:local
npm run dev
```

The seed only fills an empty database. Once there are people in it, running the seed again changes nothing, so later edits to `seed/trip.json` do not reach the site. Get the file right before you load it.

## 6. Deploy (not tested)

```sh
npm run check
npm test
npm run deploy
```

This builds the site, makes the tables and puts it online with an empty database. The site stays closed until you choose a password in the next step.

Only if you are loading from files, also run `npm run seed:live`, once. If there are already people in the database, it changes nothing.

## 7. Choose your setup password (not tested)

The first deploy makes the site's signing key by itself, as the secret `SESSION_SECRET`. You choose one thing, a password of 12 characters or more. Save it in a password manager. Wrangler asks for it, so it does not end up in your shell history:

```sh
npx wrangler secret put SETUP_PASSWORD
```

Anyone who has this password can become an admin of every trip and download every answer. If the site says "This site is not set up yet", the page names the secret that is missing.

**If your copy has `GROUP_CODE` and `ORGANISER_CODE`,** it was set up with an earlier version. It keeps working as it is, and the owner's page accepts the value of `ORGANISER_CODE` as the password.

## 8. Check it, then send the link

1. Open `https://NAME.YOUR-ACCOUNT.workers.dev`. It should say you need the group link.
2. Press "I run this site" and type your setup password. Press "Make a trip" and fill in "Make your trip", with your name and a PIN. If you loaded files, open the trip instead, pick your own name, choose a PIN and press "Become an admin". Either way you should land on the Organise tab.
3. Copy the group link from the Organise tab and open it in a private window. You should see the trip and its names, but no Organise tab.
4. In the Organise tab, copy the invitation or send it by WhatsApp to a private group chat. It contains the group link.

Until you finish step 2, the group link says there is no trip yet, or that it isn't ready.

To share the work, open Organise, then Admins, and make a one-time link for someone who has set their PIN. If you change phone, make a link for yourself there first.

Ask people to set their PIN soon. Until they do, anyone with the link can take their name.

## Cloudflare Pages instead (optional)

The same site can run as a Pages project, with a `pages.dev` address. Put the ids in `pages/wrangler.jsonc` as well, and use `npm run deploy:pages`. Create the project first, and set the secrets with `npx wrangler pages secret put NAME --project-name PROJECT`. With Wrangler 4.177, `npx wrangler pages project create` made a Worker unless `--force` was added, so check in the dashboard that you got a Pages project. For a new site, the Worker above is simpler.

## Update (not tested on a live site)

Download a [backup](#back-up) first. The new version is on the owner's page and on the [releases page](https://github.com/prasoonparihar/tripbunks/releases). Updates never happen by themselves.

**On your computer**, with your own changes committed:

```sh
node scripts/update.mjs
npm ci
npm run check
npm test
npm run deploy
```

The first line brings in the newest release and keeps your database ids. If you and the release changed the same file, it stops, names the file and changes nothing.

**In the browser**, if you used the Deploy button. Cloudflare leaves the update workflow out of your copy, so add it once **(not tested)**:

1. Open your copy on GitHub, press "Add file", then "Create new file", and name it `.github/workflows/update.yml`.
2. Paste in [this file](https://github.com/prasoonparihar/tripbunks/blob/main/.github/workflows/update.yml) and commit it.

From then on, open Actions, "Update TripBunks", "Run workflow". Cloudflare builds the new version by itself.

`npm run deploy` also applies new database changes. To change your setup password, run its `secret put` command again. Admins stay admins. Never change `SESSION_SECRET`: it signs out everyone and makes every PIN stop working.

Coming from a version without named admins? After updating, open your organiser link once more, sign in and press "Become an admin". Nobody is an admin until you do. Everyone's answers stay.

Coming from a version that held a single trip? Your trip becomes the first one, with every answer, PIN and sign-in. Anyone saving at that moment sees an error and can try again. If you changed the dates or places in the code, move them to `shared/demo.ts` before you deploy.

This version also lets admins edit the trip on the site. Checklist ticks and prices carry over by themselves. A trip that was never edited still follows `shared/demo.ts`, so keep your version of that file until you have opened "Edit the trip" and saved once.

## Back up

Open your site, press "I run this site" (or open `/#site`), and press "Download a backup". The file holds every trip: names, flights, notes, votes, stays, booking details, comments, updates, expenses and payments. Store it somewhere private, and never commit it. PINs and ticket files are not in it, so ask people to keep their original tickets.

To restore, set up a new empty copy, open the same page and choose the file. A backup never goes into a site that already has a trip. After restoring:

1. Trips have new links. The owner's page lists them.
2. Open each trip from there, pick your name, press "No code? Choose a new PIN" and become its admin again.
3. Everyone else who had a PIN needs a code from their admin, from the Organise tab. Until then nobody can take their name.

There is also a command for a full copy of the database, with the PINs in their protected form **(not tested)**: `npx wrangler d1 export DB --remote --output backup.sql`.

D1 can also go back in time. The free plan covers the last 7 days ([Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)). Restoring overwrites the live database:

```sh
npx wrangler d1 time-travel info DB
npx wrangler d1 time-travel restore DB --timestamp=2027-10-01T09:00:00+00:00
```

## Remove someone who was in the seed file

First remove them from `seed/trip.json`, so they do not come back. Then run **(not tested)**:

```sh
npx wrangler d1 execute DB --remote --command "DELETE FROM members WHERE id = 'their-id'"
npx wrangler d1 execute DB --remote --command "DELETE FROM old_people WHERE id = 'their-id'"
```

This deletes their answers too. Their ticket files stay in KV until they expire, so ask them to remove their tickets on the site first.

## After the trip

To finish with one trip, open Organise, then "When the trip is over". You can archive it, or delete it with 7 days to undo that. The daily clean-up job runs only on the Worker. On Pages, a deleted trip is erased the next time someone starts or deletes a trip.

## Delete the whole site (not tested)

Ticket files expire by themselves. Names, flights, notes and votes do not. This cannot be undone, so save anything you need first:

```sh
npx wrangler delete
npx wrangler d1 delete tripbunks
npx wrangler kv namespace delete --namespace-id YOUR_KV_NAMESPACE_ID
```

Use the real namespace id in the last command. Then:

1. Check in the dashboard that the Pages project, the D1 database and the KV namespace are gone.
2. Delete any `backup.sql` files, and your copy of `seed/trip.json` with real names.
3. Delete `.dev.vars` and the `.wrangler` folder.
