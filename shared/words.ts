/** Turns dates, names and counts into words. */

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parts(date: string): { weekday: string; day: number; month: string } {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return { weekday: WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!, day: d, month: MONTHS[m - 1]! };
}

/** "Wed 13 Oct" */
export function longDay(date: string): string {
  const { weekday, day, month } = parts(date);
  return `${weekday} ${day} ${month}`;
}

/** "Wed 13" */
export function shortDay(date: string): string {
  const { weekday, day } = parts(date);
  return `${weekday} ${day}`;
}

export const weekday = (date: string): string => parts(date).weekday;
export const dayNumber = (date: string): number => parts(date).day;

const LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "13 to 19 October 2027", "30 October to 2 November 2027" or "30 December 2027 to 3 January 2028" */
export function dateRange(first: string, last: string): string {
  const [[y1, m1, d1], [y2, m2, d2]] = [first, last].map((d) => d.split('-').map(Number)) as [[number, number, number], [number, number, number]];
  const month = (m: number) => LONG_MONTHS[m - 1]!;
  const end = `${d2} ${month(m2)} ${y2}`;
  if (y1 !== y2) return `${d1} ${month(m1)} ${y1} to ${end}`;
  return m1 === m2 ? `${d1} to ${end}` : `${d1} ${month(m1)} to ${end}`;
}

/** "October 2027" */
export function monthOf(date: string): string {
  const [y, m] = date.split('-').map(Number) as [number, number];
  return `${LONG_MONTHS[m - 1]} ${y}`;
}

/** "Asha, Priya and Rohan" */
export function listOf(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** "1 bed", "6 beds" */
export function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "6" when every night is the same, otherwise "8, then 6". */
export function overNights(values: readonly number[]): string {
  const runs = values.filter((v, i) => i === 0 || v !== values[i - 1]);
  return runs.join(', then ');
}

/** "19 days to go". Dates are YYYY-MM-DD. */
export function countdown(today: string, first: string, last: string): string {
  const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
  const left = day(first) - day(today);
  if (left > 1) return `${left} days to go`;
  if (left === 1) return 'Tomorrow!';
  if (left === 0) return 'Today!';
  return today <= last ? "It's happening" : 'Until next time';
}

/** Two letters for each name, all different: Asha is As, so Asim becomes Ai. */
export function initialsFor(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const letters = [...name.replace(/[^\p{L}\p{N}]/gu, '')];
    const first = letters[0] ?? '?';
    const pick = letters.slice(1).map((l) => first + l).find((pair) => !used.has(pair.toUpperCase())) ?? first;
    used.add(pick.toUpperCase());
    return pick;
  });
}
