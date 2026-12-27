/** Finds airports, dates, times and flight numbers in the text of a ticket, and where each one is. */
import { addDays } from './itinerary';
import type { Leg } from './types';

const AIRPORTS = new Set(
  (
    'BKK DMK HKT UTP KBV USM CNX ' +
    'DEL BOM BLR MAA HYD CCU COK AMD GOI GOX PNQ JAI LKO ATQ TRV IXC NAG IDR GAU VTZ BBI PAT SXR IXB VNS CCJ TRZ CJB IXE STV BDQ RPR IXR NMI DXN ' +
    'LHR LGW STN LTN LCY MAN BHX EDI GLA BRS NCL LBA DUB CDG ORY FRA MUC BER DUS HAM AMS BRU ZRH GVA VIE CPH ARN OSL HEL MAD BCN LIS FCO MXP ATH WAW PRG BUD SAW ' +
    'DXB DWC AUH SHJ DOH BAH KWI MCT RUH JED DMM CAI NBO ADD JNB CPT MRU ' +
    'SIN KUL PEN SZB HKG MFM CAN PVG SHA PEK PKX CTU TFU KMG SZX XIY WUH TPE KHH ICN GMP NRT HND KIX NGO FUK HAN SGN DAD RGN CMB DAC CGP KTM MLE PNH KTI REP SAI VTE LPQ MNL CEB CGK DPS ' +
    'SYD MEL BNE PER AKL JFK EWR BOS IAD ORD SFO LAX SEA YYZ YVR DFW ATL MIA'
  ).split(' '),
);

/** Place names that stand in for a code. Checked only when the code itself is missing nearby. */
const PLACES: [RegExp, string][] = [
  [/suvarnabhumi/gi, 'BKK'], [/don\s?mue?ang/gi, 'DMK'], [/phuket/gi, 'HKT'], [/u-?tapao/gi, 'UTP'], [/bangkok/gi, 'BKK'],
  [/new delhi|\bdelhi\b/gi, 'DEL'], [/navi mumbai/gi, 'NMI'], [/mumbai/gi, 'BOM'], [/bengaluru|bangalore/gi, 'BLR'], [/chennai/gi, 'MAA'], [/hyderabad/gi, 'HYD'],
  [/kolkata/gi, 'CCU'], [/kochi|cochin/gi, 'COK'], [/ahmedabad/gi, 'AMD'], [/\bpune\b/gi, 'PNQ'], [/\bgoa\b/gi, 'GOI'], [/jaipur/gi, 'JAI'],
  [/lucknow/gi, 'LKO'], [/heathrow/gi, 'LHR'], [/gatwick/gi, 'LGW'], [/manchester/gi, 'MAN'], [/birmingham/gi, 'BHX'], [/edinburgh/gi, 'EDI'],
  [/abu dhabi/gi, 'AUH'], [/\bdubai\b/gi, 'DXB'], [/\bdoha\b/gi, 'DOH'], [/muscat/gi, 'MCT'], [/istanbul/gi, 'IST'], [/singapore/gi, 'SIN'],
  [/kuala lumpur/gi, 'KUL'], [/hong kong/gi, 'HKG'], [/colombo/gi, 'CMB'], [/\blondon\b/gi, 'LHR'],
  // Some booking sites print only the airport's own name.
  [/kempegowda/gi, 'BLR'], [/indira gandhi/gi, 'DEL'], [/chhatrapati shivaji/gi, 'BOM'], [/rajiv gandhi/gi, 'HYD'], [/netaji subha/gi, 'CCU'],
  [/sardar vallabhbhai/gi, 'AMD'], [/dabolim/gi, 'GOI'], [/manohar international|\bmopa\b/gi, 'GOX'], [/chaudhary charan/gi, 'LKO'],
  [/thiruvananthapuram|trivandrum/gi, 'TRV'], [/tiruchirappalli|trichy/gi, 'TRZ'], [/coimbatore/gi, 'CJB'], [/visakhapatnam/gi, 'VTZ'],
  [/guwahati/gi, 'GAU'], [/amritsar/gi, 'ATQ'], [/chandigarh/gi, 'IXC'], [/nagpur/gi, 'NAG'], [/\bindore\b/gi, 'IDR'], [/bhubaneswar/gi, 'BBI'],
  [/varanasi/gi, 'VNS'], [/\bpatna\b/gi, 'PAT'], [/\bkrabi\b/gi, 'KBV'], [/samui/gi, 'USM'], [/chiang mai/gi, 'CNX'],
];

/** Different airports of one city count as the same place when mentions are merged. */
const SAME_PLACE: Record<string, string> = { DMK: 'BKK', LGW: 'LHR', STN: 'LHR', LTN: 'LHR', LCY: 'LHR' };
export const place = (code: string) => SAME_PLACE[code] ?? code;

const AIRLINES =
  'AI|IX|6E|SG|QP|UK|TG|FD|XJ|SL|VZ|PG|DD|WE|BA|VS|EK|FZ|EY|QR|GF|KU|WY|SV|XY|TK|PC|LH|LX|OS|AF|KL|AY|SK|SQ|TR|MH|AK|OD|D7|CX|HX|UO|CZ|CA|MU|HU|9C|VN|VJ|UL|BG|BS|RA|KE|OZ|JL|NH|JQ|QF|UA|AA|DL|AC|LO|G9|3L|J9|8M|K6|MF|3U|ZH|GA|QZ|PR|5J|NZ|ET|KQ|MK|MS|RJ';

/** Words that mean a nearby time is not a departure or an arrival. */
const NOT_A_FLIGHT_TIME = /(boarding|gate|check-?\s?in|counter|report|opens?|closes?|booked|booking date|issued|printed|duration|layover|transit time|stopover|travel time|flying time|flight time|connection)[^\n]{0,22}$/i;
const IS_A_FLIGHT_TIME = /(depart\w*|arriv\w*|\bdep\b|\barr\b|\bstd\b|\bsta\b|lands?|take-?off)[^\n]{0,22}$/i;

export interface Mark {
  at: number;
  end: number;
}
export interface Airport extends Mark {
  code: string;
  isName: boolean; // "Suvarnabhumi" rather than "BKK"
}
export interface Clock extends Mark {
  time: string;
  nextDay: boolean;
  role: Leg | null; // 'out' = a departure, 'in' = an arrival, when the ticket says so
}
export interface Day extends Mark {
  date: string;
}
export interface FlightNo extends Mark {
  no: string;
}

/** Repairs the letter and digit mix-ups that reading a screenshot tends to produce. */
export function tidy(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u00a0\t]+/g, ' ')
    .replace(/(?<![A-Za-z0-9])[OoQ](\d)([:.]\d\d)/g, '0$1$2')
    .replace(/(?<!\d)(\d{1,2}):[OoQ](\d)(?!\d)/g, '$1:0$2')
    .replace(/(?<!\d)(\d{1,2}):(\d)[OoQ](?![A-Za-z0-9])/g, '$1:$20')
    .replace(/(?<![A-Za-z0-9])[lI|](\d)(?=[\s-]?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))/gi, '1$1');
}

/** Whether two mentions of one place are really the same mention, as in "Bangkok (BKK) Suvarnabhumi". */
function describes(text: string, a: Mark, b: Mark): boolean {
  const [first, second] = a.at < b.at ? [a, b] : [b, a];
  if (second.at - first.end > 70) return false;
  // A heading's "Bangkok" is not the "Don Mueang" beside a time on a later line.
  const between = text.slice(first.end, second.at);
  return !(between.includes('\n') && /\d[:.]\d\d/.test(between));
}

export function findAirports(text: string): Airport[] {
  const found: Airport[] = [];
  for (const m of text.matchAll(/(\()?(?<![A-Za-z])([A-Z]{3})(?![A-Za-z])/g)) {
    const code = m[2]!;
    // "IST" is usually a time zone on Indian tickets, so only trust it in brackets.
    if (AIRPORTS.has(code) || (code === 'IST' && m[1])) {
      found.push({ code, at: m.index, end: m.index + m[0].length, isName: false });
    }
  }
  for (const [pattern, code] of PLACES) {
    for (const m of text.matchAll(pattern)) {
      const mark = { code, at: m.index, end: m.index + m[0].length, isName: true };
      if (!found.some((a) => place(a.code) === place(code) && describes(text, a, mark))) found.push(mark);
    }
  }
  return found.sort((a, b) => a.at - b.at);
}

const MONTHS = ['jan(?:uary)?', 'feb(?:ruary)?', 'mar(?:ch)?', 'apr(?:il)?', 'may', 'june?', 'july?', 'aug(?:ust)?', 'sept?(?:ember)?', 'oct(?:ober)?', 'nov(?:ember)?', 'dec(?:ember)?'];

/** Finds dates near the given ones. Others, such as the day it was booked, are left out. */
export function findDates(text: string, [earliest, latest]: readonly [string, string]): Day[] {
  const [from, to] = [addDays(earliest, -2), addDays(latest, 3)];
  const years = [...new Set([from, to].map((d) => d.slice(0, 4)))];
  const found: Day[] = [];
  const add = (m: RegExpMatchArray, d: number, month: number, year: string | undefined) => {
    // Tickets often leave the year out. Only one can fit, even for a trip over New Year.
    const tries = year === undefined ? years : [year.length === 2 ? `20${year}` : year];
    const date = tries.map((y) => `${y}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`).find((x) => x >= from && x <= to);
    if (!date || addDays(date, 0) !== date) return;
    const mark = { date, at: m.index!, end: m.index! + m[0].length };
    if (!found.some((f) => f.at < mark.end && mark.at < f.end)) found.push(mark);
  };
  const yy = years.map((y) => y.slice(2)).join('|');
  // Only the trip's own months, so words such as "may" and "mar" rarely get in the way.
  const months = new Set<number>();
  for (let day = from; day <= to; day = addDays(day, 1)) months.add(Number(day.slice(5, 7)));
  for (const month of months) {
    const name = MONTHS[month - 1]!;
    // Not after a colon: in "09:12, October 14" the 12 is minutes, not a day.
    for (const m of text.matchAll(new RegExp(`(?<!\\d)(?<!\\d[:.])(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-.,/]{0,3}${name}(?![a-z])(?:[\\s\\-.,/']{0,3}(20\\d\\d|${yy})(?![\\d:]))?`, 'gi'))) add(m, Number(m[1]), month, m[2]);
    for (const m of text.matchAll(new RegExp(`(?<![a-z])${name}[\\s.]{0,2}(\\d{1,2})(?:st|nd|rd|th)?(?![\\d:])(?:[\\s,]{1,3}(20\\d\\d)(?![\\d:]))?`, 'gi'))) add(m, Number(m[1]), month, m[2]);
  }
  for (const m of text.matchAll(/(?<!\d)(20\d\d)[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g)) add(m, Number(m[3]), Number(m[2]), m[1]);
  for (const m of text.matchAll(new RegExp(`(?<!\\d)(\\d{1,2})[-/.](\\d{1,2})[-/.](20\\d\\d|${yy})(?![\\d:])`, 'g'))) {
    add(m, Number(m[1]), Number(m[2]), m[3]);
    add(m, Number(m[2]), Number(m[1]), m[3]); // month first
  }
  return found.sort((a, b) => a.at - b.at);
}

const LABEL = /(depart\w*|\bdep\b|\bstd\b|take-?off|leaves?)|(arriv\w*|\barr\b|\bsta\b|lands?)/gi;

/** Whether the ticket calls a time a departure or an arrival, on the same line or on a label just above it. */
function roleOf(text: string, at: number): Leg | null {
  const lineStart = text.lastIndexOf('\n', at - 1) + 1;
  const beside = [...text.slice(Math.max(lineStart, at - 40), at).matchAll(LABEL)].pop();
  if (beside) return beside[1] ? 'out' : 'in';
  if (lineStart === 0) return null;
  const above = [...text.slice(text.lastIndexOf('\n', lineStart - 2) + 1, lineStart).matchAll(LABEL)];
  // Two labels above are the headings of a table, which say nothing about one time.
  return above.length === 1 ? (above[0]![1] ? 'out' : 'in') : null;
}

export function findTimes(text: string): Clock[] {
  const found: Clock[] = [];
  const add = (m: RegExpMatchArray, hour: number, minute: string, half: string | undefined) => {
    let h = hour;
    if (half) {
      if (h < 1 || h > 12) return;
      h = (h % 12) + (/^p/i.test(half) ? 12 : 0);
    }
    const before = text.slice(Math.max(0, m.index! - 40), m.index!);
    const line = before.slice(before.lastIndexOf('\n') + 1);
    if (NOT_A_FLIGHT_TIME.test(line) && !IS_A_FLIGHT_TIME.test(line)) return;
    const end = m.index! + m[0].length;
    found.push({
      time: `${String(h).padStart(2, '0')}:${minute}`,
      at: m.index!,
      end,
      nextDay: /^[^\n]{0,8}(\(?\+\s?1\)?|next day)/i.test(text.slice(end, end + 24)),
      role: roleOf(text, m.index!),
    });
  };
  for (const m of text.matchAll(/(?<![\d:.])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?!\d)(?:\s?([ap])\.?m\b\.?)?/gi)) add(m, Number(m[1]), m[2]!, m[3]);
  for (const m of text.matchAll(/(?<![\d:.])([01]?\d|2[0-3])\.([0-5]\d)\s?(?:hrs?\b|([ap])\.?m\b)/gi)) add(m, Number(m[1]), m[2]!, m[3]);
  for (const m of text.matchAll(/(?<![\d:.])([01]\d|2[0-3])([0-5]\d)\s?(?:hrs?|hours)\b/gi)) add(m, Number(m[1]), m[2]!, undefined);
  return found.sort((a, b) => a.at - b.at);
}

export function findFlightNos(text: string): FlightNo[] {
  const pattern = new RegExp(`(?<![A-Za-z0-9])(${AIRLINES})[ -]{0,3}(\\d{1,4})(?![A-Za-z0-9:.%/]|\\s?(?:kgs?|hrs?|pcs?)\\b)`, 'g');
  return [...text.matchAll(pattern)].map((m) => ({ no: `${m[1]}${Number(m[2])}`, at: m.index, end: m.index + m[0].length }));
}
