# Security

## Supported versions

Only the latest commit on the default branch gets security fixes. There are no maintained older releases. If you host your own copy, update it from there.

## Reporting a problem

Please report privately, not in a public issue, discussion or pull request.

On this repository's GitHub page, open **Security**, then **Report a vulnerability**. Only the maintainers can see it. Include what you did, what happened, and which commit you tested.

Test against your own copy with made-up data. Do not test against anyone else's trip site: they hold real people's travel plans.

This is a small volunteer project, so there is no promised response time and no bounty.

## How it protects a trip

The planner is made for one small group of friends who trust each other. It is not made for strangers sharing a site.

| Who | How they get in | What they can see or do |
| --- | --- | --- |
| Someone without the link | – | The empty page. The API refuses them. |
| Someone with the group link | A secret code in the address | Names, travel dates and times, who sleeps where, votes and stays. They can pick a name or add their own. |
| A signed-in person | A name and a PIN | The above, plus booking details, and their own flight numbers, notes and tickets. Someone who added their own name sees no booking details until the organiser approves them. |
| The organiser | A separate secret link | Everything, including every ticket. They can change the plan, reset PINs and remove people. |

- **Codes and cookies.** Codes are compared in constant time. Sign-in cookies are signed, sent only over HTTPS on a live site, and hidden from page scripts. PINs are stored only as a keyed hash. Repeated wrong PINs lock a name for longer each time, and a PIN reset needs a one-time code from the organiser.
- **Changes** need a custom request header, so another website cannot make them on someone's behalf.
- **Tickets** are read on the person's own device, then stored. The server accepts only PDF, PNG, JPG and WebP, checked from the file's contents, up to 10 MB each and 4 per person. Only the owner and the organiser can open them. Files expire on a date set in the code.
- **Typed text** is shown as text, never as HTML. Links typed by the organiser must be `https://`.
- **The address holds the group code**, so pages send no referrer, ask search engines to stay away, and request logging is off in the Worker's configuration.

## Known limits

- **The group link is the main lock.** Treat everyone who has it as a member of the trip. If it leaks, change it.
- **PINs are a light lock between friends.** They are not a replacement for real accounts.
- **There is one organiser role and one organiser link.** Everyone who uses it has the same power. It cannot be withdrawn from one person, and there is no record of who changed what.
- **Files are not end-to-end encrypted.** The organiser, and whoever controls the Cloudflare account, can read them.
- **Only ticket files expire by themselves.** Names, flights, notes and votes stay in the database until you delete them.
- **There is no built-in rate limiting** across the whole site.

## If you host it yourself

Before you share the link:

- [ ] Make three different long random values for `GROUP_CODE`, `ORGANISER_CODE` and `SESSION_SECRET`, for example with `openssl rand -hex 32` run once for each. Never use the example values.
- [ ] Store them as Cloudflare secrets. Keep `.dev.vars` and `.live.vars` out of git.
- [ ] Use your own D1 database and KV namespace. Do not share them with a demo or test site.
- [ ] Replace the demo people and stays. Keep your real trip data out of any public fork.
- [ ] Set the sign-in end date in `worker/auth.ts` and the ticket expiry date in `worker/tickets.ts` to suit your trip.
- [ ] Add a Cloudflare rate limiting rule for `/api/*` and `/o/*` if your plan and domain allow it.
- [ ] Turn on two-factor sign-in for your Cloudflare and GitHub accounts.

While the trip is on:

- [ ] Send the group link only in a private chat, and never post a screenshot that shows the address.
- [ ] Keep the organiser link to yourself. Do not open it on a shared device.
- [ ] Ask people to hide booking references and passport numbers before they upload a ticket. The planner needs only dates, times, airports and flight numbers.
- [ ] If a link leaks, change that code and deploy again. Changing `ORGANISER_CODE` signs out every organiser. Changing `SESSION_SECRET` signs out everyone and makes every saved PIN stop working, so each PIN then has to be reset.
- [ ] Install updates, then delete old deployments you no longer need.

After the trip:

- [ ] Delete the site, the D1 database and the KV namespace.
