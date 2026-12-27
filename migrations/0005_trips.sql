-- Several trips in one database. Every table now belongs to a trip, directly or through a member.
-- The old tables are renamed, not changed, so the answers in them stay as a safety copy. A later migration removes them.

ALTER TABLE people RENAME TO old_people;
ALTER TABLE flights RENAME TO old_flights;
ALTER TABLE nights RENAME TO old_nights;
ALTER TABLE prefs RENAME TO old_prefs;
ALTER TABLE stays RENAME TO old_stays;
ALTER TABLE stay_rates RENAME TO old_stay_rates;
ALTER TABLE stops RENAME TO old_stops;
ALTER TABLE votes RENAME TO old_votes;
ALTER TABLE tickets RENAME TO old_tickets;
ALTER TABLE admins RENAME TO old_admins;
ALTER TABLE admin_invites RENAME TO old_admin_invites;
ALTER TABLE activity RENAME TO old_activity;

CREATE TABLE trips (
  id TEXT PRIMARY KEY,
  -- A TripPlan as JSON. Empty for a trip from before this migration: its plan is still in shared/demo.ts.
  plan TEXT,
  reply_by TEXT,
  book_by TEXT,
  -- Goes up when the group link is changed, which ends the old link.
  link_version INTEGER NOT NULL DEFAULT 1,
  -- 1 for the trip that GROUP_CODE opens.
  is_first INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX one_first_trip ON trips (is_first) WHERE is_first = 1;

-- One person, with the PIN they use on every trip they are on.
CREATE TABLE profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  pin_mac TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- A person's place on one trip. Only this id is ever sent to the site, never the profile's.
CREATE TABLE members (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
  -- Empty until someone picks the name, and while their PIN is reset.
  profile_id TEXT REFERENCES profiles (id) ON DELETE SET NULL,
  name TEXT NOT NULL COLLATE NOCASE,
  position INTEGER NOT NULL,
  approved INTEGER NOT NULL DEFAULT 1,
  sheet_land_date TEXT,
  sheet_land_time TEXT,
  sheet_leave_date TEXT,
  sheet_leave_time TEXT,
  arrival_choice TEXT CHECK (arrival_choice IN ('straight', 'rest', 'near', 'late-ride')),
  nights_confirmed INTEGER NOT NULL DEFAULT 0,
  pin_fails INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  lock_level INTEGER NOT NULL DEFAULT 0,
  reset_mac TEXT,
  reset_expires INTEGER,
  reset_fails INTEGER NOT NULL DEFAULT 0,
  -- Lets a sign-in from before this migration carry on, once per phone.
  old_session INTEGER,
  UNIQUE (trip_id, name),
  UNIQUE (trip_id, profile_id),
  UNIQUE (trip_id, id)
);
CREATE INDEX members_by_profile ON members (profile_id);

-- A phone or computer someone has signed in on, and the trips it can open. The id is a keyed hash of its cookie.
CREATE TABLE phones (
  id TEXT PRIMARY KEY,
  expires INTEGER NOT NULL
);
CREATE TABLE phone_members (
  phone_id TEXT NOT NULL REFERENCES phones (id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  -- 0 after "Not me?". An admin who enters their PIN again on the same phone is still an admin there.
  signed_in INTEGER NOT NULL DEFAULT 1,
  -- Matches admins.key on phones where they are an admin.
  admin_key TEXT,
  PRIMARY KEY (phone_id, member_id)
);
CREATE INDEX phones_by_member ON phone_members (member_id);

CREATE TABLE flights (
  member_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  leg TEXT NOT NULL CHECK (leg IN ('in', 'out')),
  date TEXT NOT NULL,
  time TEXT,
  flight_no TEXT,
  airport TEXT,
  source TEXT NOT NULL CHECK (source IN ('typed', 'ticket')),
  PRIMARY KEY (member_id, leg)
);
CREATE TABLE nights (
  member_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  night TEXT NOT NULL,
  answer TEXT NOT NULL CHECK (answer IN ('in', 'maybe', 'out')),
  set_by TEXT NOT NULL CHECK (set_by IN ('self', 'organiser')),
  PRIMARY KEY (member_id, night)
);
CREATE TABLE prefs (
  member_id TEXT PRIMARY KEY REFERENCES members (id) ON DELETE CASCADE,
  sharing TEXT NOT NULL CHECK (sharing IN ('double', 'own-bed', 'own-room')),
  note TEXT NOT NULL DEFAULT '',
  passport INTEGER NOT NULL DEFAULT 0,
  visa INTEGER NOT NULL DEFAULT 0,
  phuket_flight INTEGER NOT NULL DEFAULT 0,
  arrival_card INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE tickets (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  added_at INTEGER NOT NULL
);
CREATE INDEX tickets_by_member ON tickets (member_id);

-- What has been decided for each place in the trip's plan. Money is in the smallest coin.
CREATE TABLE stops (
  trip_id TEXT NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
  city TEXT NOT NULL,
  start_count INTEGER NOT NULL DEFAULT 0,
  booked_by TEXT REFERENCES members (id) ON DELETE SET NULL,
  chosen_stay_id TEXT REFERENCES stays (id) ON DELETE SET NULL,
  booked_count INTEGER,
  paid_minor INTEGER,
  join_url TEXT,
  address TEXT,
  check_in TEXT,
  check_out TEXT,
  house_note TEXT,
  PRIMARY KEY (trip_id, city)
);
CREATE TABLE stays (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL,
  city TEXT NOT NULL,
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  area TEXT NOT NULL,
  url TEXT NOT NULL,
  sleeps INTEGER NOT NULL,
  double_beds INTEGER NOT NULL,
  single_beds INTEGER NOT NULL,
  bed_note TEXT NOT NULL DEFAULT '',
  min_nights INTEGER NOT NULL DEFAULT 1,
  checked_on TEXT NOT NULL,
  good_to_know TEXT NOT NULL DEFAULT '[]',
  watch_out TEXT NOT NULL DEFAULT '[]',
  quote_minor INTEGER,
  UNIQUE (trip_id, id),
  FOREIGN KEY (trip_id, city) REFERENCES stops (trip_id, city) ON DELETE CASCADE
);
CREATE TABLE stay_rates (
  stay_id TEXT NOT NULL REFERENCES stays (id) ON DELETE CASCADE,
  night TEXT NOT NULL,
  amount_minor INTEGER NOT NULL,
  PRIMARY KEY (stay_id, night)
);
-- The database itself refuses a vote by someone on one trip for a stay on another.
CREATE TABLE votes (
  trip_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  stay_id TEXT NOT NULL,
  value TEXT NOT NULL CHECK (value IN ('love', 'happy', 'no')),
  PRIMARY KEY (member_id, stay_id),
  FOREIGN KEY (trip_id, member_id) REFERENCES members (trip_id, id) ON DELETE CASCADE,
  FOREIGN KEY (trip_id, stay_id) REFERENCES stays (trip_id, id) ON DELETE CASCADE
);

CREATE TABLE admins (
  member_id TEXT PRIMARY KEY REFERENCES members (id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  added_at INTEGER NOT NULL
);
CREATE TABLE admin_invites (
  member_id TEXT PRIMARY KEY REFERENCES members (id) ON DELETE CASCADE,
  mac TEXT NOT NULL UNIQUE,
  made_by TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE TABLE activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id TEXT NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  who TEXT NOT NULL,
  what TEXT NOT NULL
);
CREATE INDEX activity_by_trip ON activity (trip_id, id);

-- The trip that is already here becomes the first one. On an empty database this copies nothing.

INSERT INTO trips (id, reply_by, book_by, is_first, created_at)
  SELECT 'first', (SELECT value FROM settings WHERE key = 'reply_by'), (SELECT value FROM settings WHERE key = 'book_by'), 1, unixepoch() * 1000
  WHERE EXISTS (SELECT 1 FROM old_people);
INSERT INTO profiles (id, name, pin_mac, created_at) SELECT id, name, pin_mac, unixepoch() * 1000 FROM old_people WHERE pin_mac IS NOT NULL;
-- PINs, reset codes and tickets are tied to a person's old id, so it stays the same.
INSERT INTO members (id, trip_id, profile_id, name, position, approved, sheet_land_date, sheet_land_time, sheet_leave_date, sheet_leave_time,
    arrival_choice, nights_confirmed, pin_fails, locked_until, lock_level, reset_mac, reset_expires, reset_fails, old_session)
  SELECT id, 'first', CASE WHEN pin_mac IS NOT NULL THEN id END, name, position, approved, sheet_land_date, sheet_land_time, sheet_leave_date, sheet_leave_time,
    CASE arrival_choice WHEN 'bangkok' THEN 'near' ELSE arrival_choice END, nights_confirmed, pin_fails, locked_until, lock_level, reset_mac, reset_expires, reset_fails, session_version
  FROM old_people;
INSERT INTO flights SELECT person_id, leg, date, time, flight_no, airport, source FROM old_flights;
INSERT INTO nights SELECT person_id, night, answer, set_by FROM old_nights;
INSERT INTO prefs SELECT person_id, sharing, note, passport, visa, phuket_flight, arrival_card FROM old_prefs;
INSERT INTO tickets SELECT id, person_id, mime, bytes, added_at FROM old_tickets;
INSERT INTO stops (trip_id, city, start_count, booked_by, booked_count, paid_minor, join_url, address, check_in, check_out, house_note)
  SELECT 'first', city, start_count, booked_by, booked_count, paid_paise, join_url, address, check_in, check_out, house_note FROM old_stops
  WHERE EXISTS (SELECT 1 FROM old_people);
INSERT INTO stays SELECT id, 'first', city, position, name, area, url, sleeps, double_beds, single_beds, bed_note, min_nights, checked_on, good_to_know, watch_out, quote_satang FROM old_stays
  WHERE EXISTS (SELECT 1 FROM old_people);
UPDATE stops SET chosen_stay_id = (SELECT chosen_stay_id FROM old_stops WHERE old_stops.city = stops.city);
INSERT INTO stay_rates SELECT stay_id, night, amount_satang FROM old_stay_rates WHERE EXISTS (SELECT 1 FROM old_people);
INSERT INTO votes SELECT 'first', person_id, stay_id, value FROM old_votes;
INSERT INTO admins SELECT person_id, key, added_at FROM old_admins;
INSERT INTO admin_invites SELECT person_id, mac, made_by, expires FROM old_admin_invites;
INSERT INTO activity (trip_id, at, who, what) SELECT 'first', at, who, what FROM old_activity ORDER BY id;
DELETE FROM settings WHERE key IN ('reply_by', 'book_by');
