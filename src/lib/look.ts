/** Photos and colours. */
import type { CityId, Stay } from '../../shared/types';

export const photo = (city: CityId, shape: 'tall' | 'wide' | 'card'): string => `/photos/${city}-${shape}.webp`;

/**
 * Stays whose own picture is in public/photos/stays/<id>.webp. Add one only if you have the right to use it.
 * The rest borrow a photo of the city, and say so.
 */
const PICTURED: ReadonlySet<string> = new Set();

export function stayPhoto(stay: Stay): { src: string; isStay: boolean } {
  if (PICTURED.has(stay.id)) return { src: `/photos/stays/${stay.id}.webp`, isStay: true };
  return { src: photo(stay.city, 'card'), isStay: false };
}

/** One colour per person, dark enough for white initials. */
export const TINTS = ['#c2410c', '#6d4aff', '#00796f', '#a0520a', '#d02f6b', '#2563eb', '#1e7a4c', '#9333ea', '#0b7299', '#c22a2a'] as const;
