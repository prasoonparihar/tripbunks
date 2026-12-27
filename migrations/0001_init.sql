-- Dates are YYYY-MM-DD and times HH:MM, Thai local time. Money is whole satang.

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE people (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  position INTEGER NOT NULL,
  -- What the group's sheet said. Empty for people added later. Never overwritten.
  sheet_land_date TEXT,
  sheet_land_time TEXT,
  sheet_leave_date TEXT,
  sheet_leave_time TEXT,
  pin_mac TEXT,
  pin_fails INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  session_version INTEGER NOT NULL DEFAULT 1,
  arrival_choice TEXT CHECK (arrival_choice IN ('straight', 'rest', 'bangkok', 'late-ride')),
  nights_confirmed INTEGER NOT NULL DEFAULT 0
);

-- Flights a person has confirmed. No row means only the sheet's plan is known.
CREATE TABLE flights (
  person_id TEXT NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  leg TEXT NOT NULL CHECK (leg IN ('in', 'out')),
  date TEXT NOT NULL,
  time TEXT,
  flight_no TEXT,
  airport TEXT,
  source TEXT NOT NULL CHECK (source IN ('typed', 'ticket')),
  PRIMARY KEY (person_id, leg)
);

-- One row per person per night, only where someone gave an answer.
CREATE TABLE nights (
  person_id TEXT NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  night TEXT NOT NULL,
  answer TEXT NOT NULL CHECK (answer IN ('in', 'maybe', 'out')),
  set_by TEXT NOT NULL CHECK (set_by IN ('self', 'organiser')),
  PRIMARY KEY (person_id, night)
);

CREATE TABLE prefs (
  person_id TEXT PRIMARY KEY REFERENCES people (id) ON DELETE CASCADE,
  sharing TEXT NOT NULL CHECK (sharing IN ('double', 'own-bed', 'own-room')),
  note TEXT NOT NULL DEFAULT '',
  passport INTEGER NOT NULL DEFAULT 0,
  visa INTEGER NOT NULL DEFAULT 0,
  phuket_flight INTEGER NOT NULL DEFAULT 0,
  arrival_card INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE stays (
  id TEXT PRIMARY KEY,
  city TEXT NOT NULL CHECK (city IN ('bangkok', 'pattaya', 'phuket')),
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
  -- The real price for the whole stay, typed in by the organiser.
  quote_satang INTEGER
);

-- Listed price per night. A missing row means the price still needs checking.
CREATE TABLE stay_rates (
  stay_id TEXT NOT NULL REFERENCES stays (id) ON DELETE CASCADE,
  night TEXT NOT NULL,
  amount_satang INTEGER NOT NULL,
  PRIMARY KEY (stay_id, night)
);

CREATE TABLE stops (
  city TEXT PRIMARY KEY CHECK (city IN ('bangkok', 'pattaya', 'phuket')),
  start_count INTEGER NOT NULL,
  booked_by TEXT REFERENCES people (id) ON DELETE SET NULL,
  chosen_stay_id TEXT REFERENCES stays (id) ON DELETE SET NULL,
  booked_count INTEGER
);

CREATE TABLE votes (
  person_id TEXT NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  stay_id TEXT NOT NULL REFERENCES stays (id) ON DELETE CASCADE,
  value TEXT NOT NULL CHECK (value IN ('love', 'happy', 'no')),
  PRIMARY KEY (person_id, stay_id)
);

-- The files themselves are in KV under "ticket:<id>".
CREATE TABLE tickets (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  added_at INTEGER NOT NULL
);
CREATE INDEX tickets_by_person ON tickets (person_id);
