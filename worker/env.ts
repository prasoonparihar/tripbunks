export interface Env {
  DB: D1Database;
  TICKETS: KVNamespace;
  ASSETS: Fetcher;
  /** What the site's owner types to set the site up, and to get back in. */
  SETUP_PASSWORD?: string;
  /** Secret part of the first trip's link. Worked out from SESSION_SECRET unless it is set. */
  GROUP_CODE: string;
  /** Secret part of the owner's link on copies from before SETUP_PASSWORD. */
  ORGANISER_CODE: string;
  /** Signs sign-in cookies and protects PINs. `npm run deploy` makes it. */
  SESSION_SECRET: string;
  /** Set only on the first address, which now forwards everyone to this one. */
  MOVED_TO?: string;
}
