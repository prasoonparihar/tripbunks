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
