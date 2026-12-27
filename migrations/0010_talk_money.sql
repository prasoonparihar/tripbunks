-- Updates from admins, comments on stays, shared expenses and payments between people.
ALTER TABLE trips ADD COLUMN chat_link TEXT;

CREATE TABLE updates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id TEXT NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  who TEXT NOT NULL,
  text TEXT NOT NULL
);
CREATE INDEX updates_by_trip ON updates (trip_id, id);

CREATE TABLE comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id TEXT NOT NULL,
  stay_id TEXT NOT NULL,
  -- Empty once that person has left the trip.
  member_id TEXT REFERENCES members (id) ON DELETE SET NULL,
  at INTEGER NOT NULL,
  text TEXT NOT NULL,
  question INTEGER NOT NULL DEFAULT 0,
  answered INTEGER NOT NULL DEFAULT 0,
  -- 1 when an admin took it away. Its text is erased.
  removed INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (trip_id, stay_id) REFERENCES stays (trip_id, id) ON DELETE CASCADE
);
CREATE INDEX comments_by_stay ON comments (trip_id, stay_id, id);
CREATE INDEX comments_by_member ON comments (member_id);

-- The newest update or comment someone has seen. `what` is "updates" or a stay's id.
CREATE TABLE seen (
  member_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  what TEXT NOT NULL,
  upto INTEGER NOT NULL,
  PRIMARY KEY (member_id, what)
);

-- Nobody who is part of an expense or a payment can be removed, so the members have no ON DELETE here.
CREATE TABLE expenses (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  what TEXT NOT NULL,
  -- What was paid, in the currency it was paid in.
  currency TEXT NOT NULL,
  amount_minor INTEGER NOT NULL,
  -- The same in the currency the group settles in, fixed when it was saved.
  settled_minor INTEGER NOT NULL,
  paid_by TEXT NOT NULL REFERENCES members (id),
  added_by TEXT NOT NULL REFERENCES members (id),
  split TEXT NOT NULL CHECK (split IN ('equal', 'shares', 'exact')),
  -- New with every save, so two people editing at once can't mix their changes.
  revision TEXT NOT NULL,
  edited INTEGER NOT NULL DEFAULT 0,
  -- The name of whoever cancelled it. It stays in the list, crossed out.
  cancelled_by TEXT
);
CREATE INDEX expenses_by_trip ON expenses (trip_id, at);
CREATE TABLE expense_shares (
  expense_id TEXT NOT NULL REFERENCES expenses (id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES members (id),
  weight INTEGER NOT NULL,
  owed_minor INTEGER NOT NULL,
  PRIMARY KEY (expense_id, member_id)
);
CREATE INDEX shares_by_member ON expense_shares (member_id);

CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  from_member TEXT NOT NULL REFERENCES members (id),
  to_member TEXT NOT NULL REFERENCES members (id),
  amount_minor INTEGER NOT NULL,
  confirmed INTEGER NOT NULL DEFAULT 0,
  cancelled_by TEXT
);
CREATE INDEX payments_by_trip ON payments (trip_id, at);
