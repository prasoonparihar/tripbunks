import { splitStay } from '../shared/money';

// Two nights at 100.00 and 80.00. Meera leaves after the first night.
const nightly = [10_000, 8_000]; // whole cents, never floats
const sleepers = [['asha', 'meera', 'ravi'], ['asha', 'ravi']];

export const owed = Object.fromEntries(splitStay(nightly, sleepers));
// { asha: 7334, meera: 3333, ravi: 7333 } adds up to exactly 18,000
