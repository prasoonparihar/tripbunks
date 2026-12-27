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
| A signed-in person | A name and a PIN | The above, plus booking details, updates, comments, everyone's expenses and payments, and their own flight numbers, notes and tickets. Someone who added their own name sees none of the group's part of this until an admin approves them. |
| An admin | Signed in, on a device where they accepted a one-time admin link or used the owner's link | Everything, including every ticket. They can change the plan, reset PINs, remove people, and add or remove admins. |
| The site's owner | The setup password, or a secret link on older copies | Every trip's link, and a backup of everything except PINs and ticket files. They can become an admin of any trip. They can also choose a new PIN for any name, so a lone admin can't be locked out for good. |

- **Codes and cookies.** Codes are compared in constant time. The sign-in cookie is a long random number, kept in the database only as a keyed hash. It is sent only over HTTPS on a live site and hidden from page scripts. PINs are stored only as a keyed hash. Repeated wrong PINs lock a name for longer each time, and a PIN reset needs a one-time code from an admin.
- **Trips are kept apart.** One site can hold several. Being on one, or running it, shows nothing of another, not even that it exists. A PIN reset by one trip's admin opens that trip only. Wrong PINs are also counted across all of a person's trips, so making extra trips gives no extra guesses. Changing a trip's link stops newcomers. People already signed in keep access, so remove anyone who shouldn't be there.
- **Admin access** never comes from a PIN alone. Each device needs its own one-time link, which works once, for 48 hours, for one named person. Opening a link does nothing until a button is pressed, so chat previews cannot use it up. Removing an admin ends their access on every device at once. The last admin cannot be removed.
- **The list of changes** says which admin did what. It leaves out codes, links and booking details, and keeps the newest 200 lines.
- **Changes** need a custom request header, so another website cannot make them on someone's behalf.
- **Expenses and payments.** Only whoever added or paid an expense can change it, and an admin can cancel it. Nobody can record a payment between two other people, and only the person who got the money can confirm it. Cancelled entries stay in the list with a name. The site records payments and never moves money. Downloaded spreadsheets can't run what people typed as a formula.
- **Messages to WhatsApp** open in the person's own app, and they press send. Updates and questions shared this way hold the group link, so they belong only in the group's chat.
- **Tickets** are read on the person's own device, then stored. The server accepts only PDF, PNG, JPG and WebP, checked from the file's contents, up to 10 MB each and 4 per person. Only the person who added them and the admins can open them. Files are deleted a week after the trip.
- **Typed text** is shown as text, never as HTML. Links typed by admins must be `https://`.
- **The address holds the group code**, so pages send no referrer, ask search engines to stay away, and request logging is off in the Worker's configuration.

## Known limits

- **The group link is the main lock.** Treat everyone who has it as a member of the trip. If it leaks, change it.
- **PINs are a light lock between friends.** They are not a replacement for real accounts.
- **All admins have the same power**, and any admin can remove any other, including whoever set up the trip.
- **The setup password always works.** Someone you remove as an admin can come back if they know it, so change `SETUP_PASSWORD` (or `ORGANISER_CODE` on older copies) when you remove a person who knows it. After 10 wrong passwords in an hour, that network has to wait.
- **A backup file is not locked.** Anyone who gets it can read every answer in it.
- **Files are not end-to-end encrypted.** Admins, and whoever controls the Cloudflare account, can read them.
- **Only ticket files expire by themselves.** Names, flights, notes, votes, comments and expenses stay in the database until you delete them.
- **There is no built-in rate limiting** across the whole site.

## If you host it yourself

Before you share the link:

- [ ] Choose a long setup password that you use nowhere else, and keep it in a password manager.
- [ ] Store secrets as Cloudflare secrets. Keep `.dev.vars` and `.live.vars` out of git.
- [ ] Use your own D1 database and KV namespace. Do not share them with a demo or test site.
- [ ] Replace the demo people and stays. Keep your real trip data out of any public fork.
- [ ] Set your dates in `shared/demo.ts`. Tickets are deleted a week after the last day.
- [ ] Add a Cloudflare rate limiting rule for `/api/*` and `/o/*` if your plan and domain allow it.
- [ ] Turn on two-factor sign-in for your Cloudflare and GitHub accounts.

While the trip is on:

- [ ] Send the group link only in a private chat, and never post a screenshot that shows the address.
- [ ] Keep the setup password and backup files to yourself. Do not use them on a shared device.
- [ ] Ask people to hide booking references and passport numbers before they upload a ticket. The planner needs only dates, times, airports and flight numbers.
- [ ] If a group link leaks, change it in the Organise tab. If the setup password leaks, set a new `SETUP_PASSWORD`. Admins stay admins. Changing `SESSION_SECRET` signs out everyone, including admins, and makes every saved PIN stop working. Open the owner's link to choose a new PIN and be an admin again, then reset the others.
- [ ] Install updates, then delete old deployments you no longer need.

After the trip:

- [ ] Delete the site, the D1 database and the KV namespace.
