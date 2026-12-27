export interface Env {
  DB: D1Database;
  TICKETS: KVNamespace;
  ASSETS: Fetcher;
  /** Secret part of the link the group opens. */
  GROUP_CODE: string;
  /** Secret part of the organiser's own link. */
  ORGANISER_CODE: string;
  /** Signs sign-in cookies and protects PINs. */
  SESSION_SECRET: string;
  /** Set only on the first address, which now forwards everyone to this one. */
  MOVED_TO?: string;
}
