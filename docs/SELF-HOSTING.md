# Host it yourself

This guide takes you from a new Cloudflare account to a private site for your group.

Your copy belongs to you. The answers and tickets are stored in your Cloudflare account, and this project's maintainers have no access to them. That also makes you responsible for them: keep the account safe, and [delete everything](#after-the-trip-delete-everything-not-tested) after the trip.

<!-- DEPLOY BUTTON: reserved for a "Deploy to Cloudflare" button. Not available yet. Add it only after it has been tested from a new account. -->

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
| Someone signed in and approved | The above, booking details, and their own flight numbers, note and tickets |
| Admins | Everything on the site, including all tickets |
| Anyone with the owner's link | Nothing at first, but they can make themselves an admin |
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

This builds the site, makes the tables and puts it online with an empty database. The site stays closed until you set the secrets in the next step.

Only if you are loading from files, also run `npm run seed:live`, once. If there are already people in the database, it changes nothing.

## 7. Set the three secrets (not tested)

| Secret | What it is |
| --- | --- |
| `GROUP_CODE` | The secret part of the link you send to the group |
| `ORGANISER_CODE` | The secret part of the owner's link, which is only for you |
| `SESSION_SECRET` | Signs the cookies and protects the PINs. Nobody types it. |

Run this three times to make three different values. Save them in a password manager:

```sh
openssl rand -hex 32
```

Then store each one. Wrangler asks for the value, so it does not end up in your shell history:

```sh
npx wrangler secret put GROUP_CODE
npx wrangler secret put ORGANISER_CODE
npx wrangler secret put SESSION_SECRET
```

Do not reuse the values from `.dev.vars`. If the site says "This site is not set up yet", a secret is missing, still an example value, or too short: the codes need at least 12 characters and `SESSION_SECRET` needs 24.

## 8. Check it, then send the link

1. Open `https://NAME.YOUR-ACCOUNT.workers.dev`. In a private window it should say you need the group link.
2. Open `https://NAME.YOUR-ACCOUNT.workers.dev/o/ORGANISER_CODE`. On an empty site you fill in "Make your trip", with your name and a PIN. If you loaded files, pick your own name, choose a PIN and press "Become an admin". Either way you should land on the Organise tab. Keep this link to yourself.
3. Open `https://NAME.YOUR-ACCOUNT.workers.dev/t/GROUP_CODE` in a private window. You should see the trip and its names, but no Organise tab.
4. In the Organise tab, copy the invitation or send it by WhatsApp to a private group chat. It contains the group link.

Until you finish step 2, the group link says there is no trip yet, or that it isn't ready.

To share the work, open Organise, then Admins, and make a one-time link for someone who has set their PIN. If you change phone, make a link for yourself there first.

Ask people to set their PIN soon. Until they do, anyone with the link can take their name.

## Cloudflare Pages instead (optional)

The same site can run as a Pages project, with a `pages.dev` address. Put the ids in `pages/wrangler.jsonc` as well, and use `npm run deploy:pages`. Create the project first, and set the secrets with `npx wrangler pages secret put NAME --project-name PROJECT`. With Wrangler 4.177, `npx wrangler pages project create` made a Worker unless `--force` was added, so check in the dashboard that you got a Pages project. For a new site, the Worker above is simpler.

## Update (not tested)

Make a [backup](#back-up-not-tested) first. Then get the new code, keeping your own changes, and run:

```sh
npm ci
npm run check
npm test
npm run deploy
```

`npm run deploy` also applies new database changes. To change a link code, run its `secret put` command again. A new `GROUP_CODE` stops the old link. A new `ORGANISER_CODE` stops the old owner's link, and admins stay admins. A new `SESSION_SECRET` signs out everyone and makes every PIN stop working. You would have to open the owner's link, choose a new PIN, become an admin again and reset the others.

Coming from a version without named admins? After updating, open your organiser link once more, sign in and press "Become an admin". Nobody is an admin until you do. Everyone's answers stay.

Coming from a version that held a single trip? Your trip becomes the first one, with every answer, PIN and sign-in. Anyone saving at that moment sees an error and can try again. If you changed the dates or places in the code, move them to `shared/demo.ts` before you deploy.

This version also lets admins edit the trip on the site. Checklist ticks and prices carry over by themselves. A trip that was never edited still follows `shared/demo.ts`, so keep your version of that file until you have opened "Edit the trip" and saved once.

## Back up (not tested)

```sh
npx wrangler d1 export DB --remote --output backup.sql
```

The file holds everyone's names, flights and notes. Store it somewhere private, and never commit it. Git ignores `.sql` files outside `migrations/`.

This does not include ticket files. Ask people to keep their originals.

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
