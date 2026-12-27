# Product

## The problem

A group trip is usually planned in a chat. Flights, nights, votes, bookings and money end up spread over messages, a spreadsheet and a payment app. One or two people then work out by hand who needs a bed on which night, and who owes what.

What the evidence says:

- KAYAK tells group travellers to move "the real planning" out of the WhatsApp thread and into a spreadsheet or checklist. [KAYAK, 2018](https://www.kayak.co.uk/news/?p=9892)
- In a 2025 survey of more than 700 US adults who had travelled with friends, over half of Gen Z and millennial travellers reported a money disagreement on a trip. Only 1 in 4 of those surveyed said their group sets a budget first. [Experian](https://www.experian.com/blogs/ask-experian/survey-financial-stress-of-traveling-with-friends/)
- Zelle, a payments company, reports that 76% of Gen Z people who paid a group expense up front were not fully repaid. It does not say how many people that figure is based on. [Zelle, 2026](https://www.zelle.com/press-releases/new-zelle-research-group-chat-lit-settling-another-story)

## Who it is for

- Friends or family taking trips together, up to 20 people on each.
- Groups who arrive and leave on different days, so the number of beds changes each night.
- One or more organisers who want the facts in one place and the chatting left in the chat.
- Someone in the group who is happy to host a small site on Cloudflare. Each group runs its own copy, and the project's maintainers never see its data.

It is not for travel agents, public events or solo travel diaries.

## What it does today

- Friends open a private link, pick their name and set a PIN. There is no account or app.
- They add flights by hand or from a ticket, which is read on their own phone.
- It works out the beds needed each night from everyone's flights and answers.
- Anyone approved can add a place to stay from a link, and everyone votes. A vote is flagged if the price or beds change afterwards.
- Whoever sets up the trip is the first admin. Admins add and remove each other with one-time links, and can see who changed what.
- One site holds several trips. Anyone approved can start or copy one, and friends join with the PIN they already have.
- An admin approves anyone who adds their own name.
- It splits each night's cost between the people there that night, to the smallest coin.
- People ask questions about a stay next to the stay, and see which ones are still open.
- Admins post updates on the site and pass them on to the group chat.
- Everyone adds what they paid. The site includes the booked stays and gives a short list of payments to settle up.
- Admins see who has not replied, and get a reminder ready to share on WhatsApp.

**Current limit:** whoever hosts the site needs a Cloudflare account and a GitHub account.

## How it compares

Checked on 27 December 2026. Stars are from GitHub and will change.

| Tool | Good at | Gap for this problem |
| --- | --- | --- |
| WhatsApp | The group is already there. It has [events with replies](https://faq.whatsapp.com/3313983622238973/?cms_platform=web). | It does not count beds or split a stay by night. |
| Google Sheets | Flexible and familiar. | Someone has to build the rules and keep them right. |
| [Splitwise](https://apps.apple.com/us/app/splitwise/id458023433) | Shared expenses. | It covers the money, not the plan. Reviewers complain about a daily limit on free entries. |
| [Wanderlog](https://apps.apple.com/app/id1476732439) | Shared itineraries, with bill splitting. | One organiser wrote that [seven friends did not want to log in](https://www.trustpilot.com/review/wanderlog.com?page=2). |
| [TripIt](https://help.tripit.com/en/support/solutions/articles/103000063367) | Keeping and sharing booked plans. | It is built around an itinerary, not group decisions. |
| [Troupe](https://www.businesswire.com/news/home/20220921005148/en) | Group votes on dates, places and stays. | We could not confirm that it is still maintained. |
| [TREK](https://github.com/liketrek/TREK) (16,608 stars) | The fullest open-source planner we found: bookings, costs, polls, guests and permissions. | Its README does not describe working out beds per night from flights. It runs as a Docker service. |
| [AdventureLog](https://github.com/seanmorley15/AdventureLog) (3,996 stars) | Travel log, maps and shared itineraries. | Its README does not describe beds or cost splitting. |
| [TRIP](https://github.com/itskovacs/trip) (1,985 stars) | A light map and trip planner. | Its README does not describe beds or cost splitting. |
| [Surmai](https://github.com/rohitkumbhar/surmai) (316 stars) | Family trip organiser with split costs and calendar export. | Its README does not describe beds per night or votes. |

If you want a full travel planner with maps and journals, use TREK. This project does a smaller job: turn everyone's flights into beds per night and a fair share for each person, with nothing for friends to install.

## Roadmap

These are plans, not promises. There are no dates. Only the steps marked done are built. Each step is meant to ship on its own.

### First: use it for your own trip

1. **Safer setup (done).** A new live site starts empty. The demo trip is only for trying it on your computer.
2. **Admins (done).** Whoever sets up the trip becomes the first admin. Any admin can add or remove others.
3. **Edit the trip on the site (done).** Name, places, dates and currencies, with no code.
4. **Add places to stay (done).** Anyone in the group can paste a link and fill in the details. Prices are what someone saw, not live prices.

### Then: plan together

5. **Your own profile.** Only you can change your answers once you have signed in. Admins can suggest a change.
6. **Every booking in one place.** Stays, group flights, transfers and activities, with deadlines.
7. **Updates for the group chat (done).** Post on the site, then share to WhatsApp in a few taps. Still to come: keeping the site on your phone's Home Screen.
8. **Comments on places to stay (done).** Ask a question and keep the answer next to the place.

### After that: money and dates

9. **Shared expenses (done).** Who paid, who shares it, and a short list of payments to settle up.
10. **Agree before you book.** Find dates, set a private budget limit, and confirm you're in.

### Later, if people ask

- Calendar export
- Other languages
- Offline use and notifications

### Not planned

- **A hosted service.** Each group runs its own copy and keeps its own data.
- **An app in the app stores.** The site works in a phone's browser.
- **Posting to WhatsApp automatically.** WhatsApp's official group tools [need an Official Business Account and allow 8 people in a group](https://developers.facebook.com/documentation/business-messaging/whatsapp/groups.md). Unofficial tools [can get an account banned](https://faq.whatsapp.com/1217634902127718). A person will always press send.
- **Copying details from Airbnb or Booking.com.** [Airbnb](https://www.airbnb.com/help/article/2908) and [Booking.com](https://booking.com/terms) do not allow automated collection.
- **Moving money.** The site will record payments, not take them.
- **Booking travel.** Book wherever you like, then add the details.
