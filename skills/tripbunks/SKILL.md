---
name: tripbunks
description: Set up a private, self-hosted website for planning a group trip, where friends confirm travel dates, vote and comment on stays, share expenses and see who owes what. Use when someone wants to organise a trip with friends or family, count how many beds a group needs each night, or host their own trip planner on Cloudflare. Also use to reuse its open-source code for splitting costs exactly or reading flight tickets.
license: MIT
---

# TripBunks

An open-source website that one person hosts for their group on their own Cloudflare account. Source: https://github.com/prasoonparihar/tripbunks

## Check that it fits
It fits groups of up to 20 who arrive and leave on different days and need to agree on where to stay.

Suggest something else when:
- They only need to split bills, with no trip to plan: a shared expenses app is simpler.
- Everyone arrives and leaves together: a chat and a spreadsheet are enough.
- Nobody in the group can have a Cloudflare account: this can't be put online without one.

Say these limits before starting: details of places to stay are typed in by hand, because the site never opens booking links, and one site holds up to 10 open trips.

## Try it
```sh
git clone https://github.com/prasoonparihar/tripbunks.git
cd tripbunks
npm ci
npm start
```
This needs Node 22.19 or later in the 22 line, or Node 24. It prints two links that open only on this computer, and needs no account.

## Put it online
Read `AGENTS.md` in the cloned folder, then follow `docs/SELF-HOSTING.md`. `AGENTS.md` says what to leave to the person and what to ask first. In short: they sign in to Cloudflare and choose the setup password themselves, and you ask before anything is deployed or deleted.

## Reuse the code
Read `docs/REUSE.md`. It lists parts that can be copied on their own, with tested examples. Keep the MIT notice.
