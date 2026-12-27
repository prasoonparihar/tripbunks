import { describe, expect, it } from 'vitest';
import { DEMO } from '../../shared/demo';
import { readTicketText } from '../../shared/ticket';

/**
 * Two common booking-site layouts. Every name, code and flight here is made
 * up: never paste a real ticket into this file.
 */
const leg = (date: string | null, time: string | null, flightNo: string | null, airport = 'BKK') => ({ date, time, flightNo, airport });
const nothing = { in: null, out: null, within: null };

/** MakeMyTrip through Amazon Pay, one flight per PDF. */
const mmt = {
  inbound: `Powered by
Happy journey
Booking powered by
Flight Booking
MakeMyTrip ID: NN0AAAA00AAAAAAA0000
E-Ticket
Order # 400-0000000-0000000
Hyderabad Bangkok 3h 45m
Airbus A321
IndiGo 6E-1067 Economy SAVER
7 Kgs 20 Kgs
PNR: ABC123
HYD 01:10
Thu, 14 Oct 2027
Rajiv Gandhi International Airport,
Hyderabad
3h 45m
duration
06:25 BKK
Thu, 14 Oct 2027
Suvarnabhumi Airport, Bangkok
Name Seat Meal Status Barcode
Asha Test
No Seat No Meal Confirmed
Entry Visa Requirements
Passport should be valid for minimum 6
months from the date of travel.
Cartons: 51cm x 61cm x 46cm - 158cm (Length + Width + Height)
Effective 1st May'25, all non-Thai nationals entering Thailand must update the Thailand Digital
Arrival Card (TDAC) online, three days prior to arrival.
Check-in counters at all Airports open 2 hours before departure.
Baggage Information
HYD - BKK, IndiGo 6E-1067
Traveller Cabin Check-in
Adult 7 Kgs 20 Kgs
Payment Summary
Adult (1 × ₹5500.00) ₹5500.00
Order Total ₹5500.00
contact MakeMyTrip at 0124-0000000.`,
  inboundAsSeen: `Flight Booking E-Ticket
MakeMyTrip ID: NN0AAAA00AAAAAAA0000 Order # 400-0000000-0000000
Hyderabad Bangkok 3h 45m
Airbus A321
IndiGo 6E-1067 Economy SAVER PNR: ABC123
7 Kgs 20 Kgs
HYD 01:10 3h 45m 06:25 BKK
Thu, 14 Oct 2027 duration Thu, 14 Oct 2027
Rajiv Gandhi International Airport, Suvarnabhumi Airport, Bangkok
Hyderabad
Name Seat Meal Status Barcode
Asha Test No Seat No Meal Confirmed`,
  outbound: `Flight Booking
E-Ticket
Order # 400-0000000-0000000
Phuket Hyderabad 3h 30m
Boeing 737 Max 8
Akasa Air QP-619 Economy SAVER
7 Kgs (1 piece only) 20 Kgs (1 piece only)
PNR: ABC123
HKT 16:15
Mon, 18 Oct 2027
Phuket, Phuket
3h 30m
duration
18:15 HYD
Mon, 18 Oct 2027
Rajiv Gandhi International Airport,
Hyderabad
Name Seat Meal Status Barcode
Baggage Information
HKT - HYD, Akasa Air QP-619
Adult 7 Kgs (1 piece only) 20 Kgs (1 piece only)
Order Total ₹5400.00`,
  outboundAsSeen: `Phuket Hyderabad 3h 30m
Boeing 737 Max 8
Akasa Air QP-619 Economy SAVER PNR: ABC123
7 Kgs (1 piece only) 20 Kgs (1 piece only)
HKT 16:15 3h 30m 18:15 HYD
Mon, 18 Oct 2027 duration Mon, 18 Oct 2027
Phuket, Phuket Rajiv Gandhi International Airport,
Hyderabad`,
};

/** Trip.com's itinerary, with the route printed as a heading more than once. */
const tripCom = (route: string, from: string, dep: string, to: string, arr: string, airline: string) => `Itinerary
Booking Information
We advise you print out your itinerary and take it with you to ensure your trip goes as smoothly as
possible.
Booking No. 1000000000000000
${route}
Name Class E-ticket No. Airline
Booking
Reference
ASHA (First
name) TEST (Last name)
Economy -- ABCDEF
Flight Information
${route}
Departure ${dep}, ${from}
Arrival ${arr}, ${to}
Airline ${airline}
Baggage Allowance
Please check the baggage information at the bottom for more details.
${route}
ASHA TEST (Adults)
Personal item 1 piece per person
Dimensions of each piece cannot exceed 40x30x10cm
Checked baggage 15 kg per person
We make the suggestion to arrive at the airport at least 2h prior to departure.`;

describe('MakeMyTrip e-tickets', () => {
  const landing = { ...nothing, in: leg('2027-10-14', '06:25', '6E1067') };
  const leaving = { ...nothing, out: leg('2027-10-18', '16:15', 'QP619', 'HKT') };
  it('reads the flight in, as the PDF stores it', () => expect(readTicketText(DEMO, mmt.inbound)).toEqual(landing));
  it('reads the flight in, as a screenshot shows it', () => expect(readTicketText(DEMO, mmt.inboundAsSeen)).toEqual(landing));
  it('reads the flight home, as the PDF stores it', () => expect(readTicketText(DEMO, mmt.outbound)).toEqual(leaving));
  it('reads the flight home, as a screenshot shows it', () => expect(readTicketText(DEMO, mmt.outboundAsSeen)).toEqual(leaving));
});

describe('Trip.com itineraries', () => {
  it('reads a flight into Thailand', () => {
    const text = tripCom('Hyderabad - Bangkok', 'Rajiv Gandhi International Airport T1', '23:10, October 13, 2027', 'Don Mueang International Airport T1', '04:35, October 14, 2027', 'Thai AirAsia FD119');
    expect(readTicketText(DEMO, text)).toEqual({ ...nothing, in: leg('2027-10-14', '04:35', 'FD119', 'DMK') });
  });

  it('reads a flight home', () => {
    const text = tripCom('Phuket - Bengaluru', 'Phuket International Airport I', '14:05, October 19, 2027', 'Kempegowda International Airport T2', '16:20, October 19, 2027', 'IndiGo 6E1932');
    expect(readTicketText(DEMO, text)).toEqual({ ...nothing, out: leg('2027-10-19', '14:05', '6E1932', 'HKT') });
  });

  it('knows a flight inside Thailand is neither the way in nor the way home', () => {
    const text = tripCom('Bangkok - Phuket', 'Don Mueang International Airport T2', '11:05, October 16, 2027', 'Phuket International Airport D', '12:30, October 16, 2027', 'Thai AirAsia FD3021');
    expect(readTicketText(DEMO, text)).toEqual({ ...nothing, within: { ...leg('2027-10-16', '11:05', 'FD3021', 'DMK'), to: 'HKT' } });
  });
});

describe('dates printed right after a time', () => {
  // Every minute that could pass for a day of the trip.
  it.each(['10', '12', '13', '15', '16', '19', '20', '22'])('does not read the minutes in 15:%s as a day', (minutes) => {
    const text = tripCom('Bangkok - Phuket', 'Don Mueang International Airport T2', `15:${minutes}, October 16, 2027`, 'Phuket International Airport D', `16:${minutes}, October 16, 2027`, 'Thai AirAsia FD3021');
    expect(readTicketText(DEMO, text).within).toEqual({ ...leg('2027-10-16', `15:${minutes}`, 'FD3021', 'DMK'), to: 'HKT' });
  });
});

describe('several flights on one ticket', () => {
  it('reads two separate bookings pasted together, landing in Bangkok and leaving from Phuket', () => {
    const both = `${mmt.inbound}\n${mmt.outbound}`;
    expect(readTicketText(DEMO, both)).toEqual({ in: leg('2027-10-14', '06:25', '6E1067'), out: leg('2027-10-18', '16:15', 'QP619', 'HKT'), within: null });
  });

  it('reads times stacked above their airports, under a route heading', () => {
    const text = `Delhi\nBangkok\n23:55\nDEL\nWed, 13 Oct\nTG 324\n05:40\nBKK\nThu, 14 Oct`;
    expect(readTicketText(DEMO, text).in).toEqual(leg('2027-10-14', '05:40', 'TG324'));
  });

  it('reads airports stacked above their times, under a route heading', () => {
    const text = `Delhi to Bangkok\nDEL\n23:55\nWed, 13 Oct\nTG 324\nBKK\n05:40\nThu, 14 Oct`;
    expect(readTicketText(DEMO, text).in).toEqual(leg('2027-10-14', '05:40', 'TG324'));
  });

  it('reads the way in, the hop to Phuket and the way home', () => {
    const text = `6E 1053  Mumbai (BOM) 01:30 13 Oct 2027 - Bangkok (BKK) 07:10 13 Oct 2027
PG 275  Bangkok (BKK) 14:20 16 Oct 2027 - Phuket (HKT) 15:50 16 Oct 2027
6E 1932  Phuket (HKT) 10:25 19 Oct 2027 - Mumbai (BOM) 13:45 19 Oct 2027`;
    expect(readTicketText(DEMO, text)).toEqual({
      in: leg('2027-10-13', '07:10', '6E1053'),
      within: { ...leg('2027-10-16', '14:20', 'PG275'), to: 'HKT' },
      out: leg('2027-10-19', '10:25', '6E1932', 'HKT'),
    });
  });
});
