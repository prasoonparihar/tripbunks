/** Who took the photos in public/photos. Keep this and the table in README.md the same. */
export interface Credit {
  what: string;
  by: string;
  source: string;
  /** Null when the licence asks for nothing. */
  licence: { name: string; url: string } | null;
}

const commons = (file: string) => `https://commons.wikimedia.org/wiki/File:${file}`;
const free = (what: string, by: string, file: string): Credit => ({ what, by, source: commons(file), licence: null });

export const CREDITS: Readonly<Record<string, Credit>> = {
  pattaya: {
    what: 'Beach at sunset (cropped)',
    by: 'PattayaPatrol',
    source: commons('DFC_5135_Golden-hour_silhouettes_palm_trees_framing_a_tranquil_Pattaya_sunset_over_the_Gulf_of_Thailand.jpg'),
    licence: { name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/' },
  },
  phuket: { what: 'Island bay', by: 'Pexels', source: 'https://www.pexels.com/license/', licence: null },
  bangkok: { what: 'City at night', by: 'Pexels', source: 'https://www.pexels.com/license/', licence: null },
  'coast-road': free('Coast road', 'Benjamin Punzalan', 'Flight_Over_Sea_Cliff_Bridge_(Unsplash).jpg'),
  lake: free('Mountain lake', 'Braxton Stuntz', 'Ripples_on_a_mountain_lake_(Unsplash).jpg'),
  hills: free('Green hills', 'Andrew Coelho', 'Lush_green_pine_forest_(Unsplash).jpg'),
  'mountain-road': free('Mountain road', 'Mark Basarab', 'Road_along_steep_mountains_(Unsplash).jpg'),
  snow: free('Snow', 'Dan Paul', 'Fir_trees_in_the_cold_snow_(Unsplash).jpg'),
  cabin: free('Cabin in the woods', 'Dawid Zawiła', 'Shack_at_sunset_(Unsplash).jpg'),
  fields: free('Open fields', 'Joseph Barrientos', 'Countryside_sunset_(Unsplash).jpg'),
  desert: free('Desert', 'Keith Hardy', 'Hiking_Through_Sand_Dunes_(Unsplash).jpg'),
  'old-town': free('Old town', 'Ostap Senyuk', 'Krakow_Old_Town_(Unsplash).jpg'),
};
