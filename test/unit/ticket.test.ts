import { describe, expect, it } from 'vitest';
import { DEMO } from '../../shared/demo';
import { readTicketText } from '../../shared/ticket';

/** Every ticket here is made up. The layouts follow common airline and booking-app designs. */
const leg = (date: string | null, time: string | null, flightNo: string | null, airport = 'BKK') => ({ date, time, flightNo, airport });

describe('reading tickets', () => {
  it('reads a return e-ticket with a code, then its time', () => {
    const text = `Booking confirmed  Booked on 20 Dec 2026
      Air India AI 332
      DEL 01:25 hrs, Wed 13 Oct 2027  New Delhi, Terminal 3
      4h 05m non-stop
      BKK 07:00 hrs, Wed 13 Oct 2027  Bangkok, Suvarnabhumi
      Baggage 25 kg
      Air India AI 335
      BKK 21:10 hrs, Tue 19 Oct 2027  Bangkok, Suvarnabhumi
      DEL 00:15 hrs, Wed 20 Oct 2027  New Delhi, Terminal 3`;
    expect(readTicketText(DEMO, text)).toMatchObject({ in: leg('2027-10-13', '07:00', 'AI332'), out: leg('2027-10-19', '21:10', 'AI335') });
  });

  it('works out the landing day of an overnight flight from +1', () => {
    const text = `Tue, 12 Oct\n11:55 PM - 5:40 AM+1\nIndiGo 6E 1053\nBOM - BKK\n4 hr 15 min  Nonstop`;
    expect(readTicketText(DEMO, text).in).toEqual(leg('2027-10-13', '05:40', '6E1053'));
  });

  it('works out the landing day when no +1 is printed', () => {
    const text = `British Airways BA 9\nLondon Heathrow (LHR) to Bangkok (BKK)\nDeparts 21:35  Arrives 15:05\nDate 12 Oct 2027`;
    expect(readTicketText(DEMO, text).in).toEqual(leg('2027-10-13', '15:05', 'BA9'));
  });

  it('reads times printed before the airport', () => {
    const text = `Flight TG 324   Class: Economy\n23:59  Delhi (DEL)  Wed 13 Oct 2027\n05:25  Bangkok (BKK)  Thu 14 Oct 2027`;
    expect(readTicketText(DEMO, text).in).toEqual(leg('2027-10-14', '05:25', 'TG324'));
  });

  it('reads a table', () => {
    const text = `Flight  From  To  Date  Departs  Arrives\nTG318  BOM  BKK  14OCT27  01:05  07:00\nTG317  BKK  BOM  19OCT27  18:55  21:55`;
    expect(readTicketText(DEMO, text)).toMatchObject({ in: leg('2027-10-14', '07:00', 'TG318'), out: leg('2027-10-19', '18:55', 'TG317') });
  });

  it("reads a travel agent's one-line format", () => {
    const text = `RP/BOMXX\n 1 TG 324 W 12OCT 2 DELBKK HK1 2359 0525+1 320 E 0\n 2 TG 323 W 18OCT 1 BKKDEL HK1 2000 2255 320 E 0`;
    expect(readTicketText(DEMO, text)).toMatchObject({ in: leg('2027-10-13', '05:25', 'TG324'), out: leg('2027-10-18', '20:00', 'TG323') });
  });

  it('uses the flight into Thailand when there is a connection', () => {
    const text = `EK 511  Delhi DEL 10:35 12 Oct 2027  to  Dubai DXB 12:50 12 Oct 2027
      Layover 9h 40m
      EK 384  Dubai DXB 22:30 13 Oct 2027  to  Bangkok BKK 07:35 14 Oct 2027`;
    expect(readTicketText(DEMO, text).in).toEqual(leg('2027-10-14', '07:35', 'EK384'));
  });

  it('is not fooled by a route heading above the details', () => {
    const text = `Your trip: BKK to DEL\n18 Oct 2027\nFlight 6E 1054\nDeparture BKK 20:35\nArrival DEL 23:20`;
    expect(readTicketText(DEMO, text)).toMatchObject({ in: null, out: leg('2027-10-18', '20:35', '6E1054') });
  });

  it('ignores the phone clock, boarding and gate times', () => {
    const text = `7:54  5G 85%\nBoarding pass\nAK 881 KUL - DMK\nBoarding 11:20  Gate closes 11:40\nDeparts 12:00  Arrives 13:15\n13/10/2027`;
    expect(readTicketText(DEMO, text).in).toEqual(leg('2027-10-13', '13:15', 'AK881', 'DMK'));
  });

  it('keeps the flight number but leaves the landing blank when only the departure is printed', () => {
    const text = `AI 332\nDEL  BKK\n12 OCT 2027\nBoarding 00:40\nDeparture 23:25`;
    expect(readTicketText(DEMO, text)).toMatchObject({ in: leg(null, null, 'AI332'), out: null });
  });

  it('reads a return trip with the times above the airports', () => {
    const text = `Tue, 12 Oct\n11:55 PM - 5:40 AM+1\n6E 1053\nBOM - BKK\n4 hr 15 min\nMon, 18 Oct\n8:35 PM - 11:20 PM\n6E 1054\nBKK - BOM\n4 hr 15 min`;
    expect(readTicketText(DEMO, text)).toMatchObject({ in: leg('2027-10-13', '05:40', '6E1053'), out: leg('2027-10-18', '20:35', '6E1054') });
  });

  it('reads a return trip with a heading, for someone landing on the 14th and leaving on the 18th', () => {
    const text = `DEL - BKK - DEL\nOnward 14 Oct 2027\nAI 332  DEL 09:10  BKK 15:00\nReturn 18 Oct 2027\nAI 335  BKK 21:10  DEL 23:55`;
    expect(readTicketText(DEMO, text)).toMatchObject({ in: leg('2027-10-14', '15:00', 'AI332'), out: leg('2027-10-18', '21:10', 'AI335') });
  });

  it('repairs letters read in place of digits', () => {
    const text = `6E 1053\nCCU O1:3O  l3 Oct 2027\nBKK O5:45  l3 Oct 2027`;
    expect(readTicketText(DEMO, text).in).toEqual(leg('2027-10-13', '05:45', '6E1053'));
  });

  it('reads month-first dates and 12-hour clocks', () => {
    const text = `UA 895  HKG 9:10 AM 10/13/2027  BKK 11:05 AM 10/13/2027`;
    expect(readTicketText(DEMO, text).in).toEqual(leg('2027-10-13', '11:05', 'UA895'));
  });

  it('reads landings in Phuket', () => {
    const text = `SQ 728 Singapore (SIN) 11:15 16 Oct 2027 Phuket (HKT) 12:20 16 Oct 2027`;
    expect(readTicketText(DEMO, text).in).toEqual(leg('2027-10-16', '12:20', 'SQ728', 'HKT'));
  });

  it('does not take a flight inside Thailand for the flight in or out', () => {
    expect(readTicketText(DEMO, 'FD 3025 DMK 15:30 16 Oct 2027 HKT 17:00 16 Oct 2027')).toMatchObject({ in: null, out: null });
  });

  it('returns nothing for text that is not a ticket, or is for other dates', () => {
    for (const text of ['', 'Lunch at 12:30 on 13 Oct 2027', 'AI 332 DEL 01:25 13 Mar 2027 BKK 07:00 13 Mar 2027']) {
      const got = readTicketText(DEMO, text);
      expect(got.in?.date ?? null).toBeNull();
      expect(got.out?.date ?? null).toBeNull();
    }
  });
});
