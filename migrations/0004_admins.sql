-- Named admins, their one-time links and a list of what admins changed. Only adds tables, so existing answers are untouched.

CREATE TABLE admins (
  person_id TEXT PRIMARY KEY REFERENCES people (id) ON DELETE CASCADE,
  -- Random, and part of the admin's cookie. Someone removed and added again needs a new link on every device.
  key TEXT NOT NULL,
  added_at INTEGER NOT NULL
);

-- One waiting link per person, stored as a keyed hash.
CREATE TABLE admin_invites (
  person_id TEXT PRIMARY KEY REFERENCES people (id) ON DELETE CASCADE,
  mac TEXT NOT NULL UNIQUE,
  made_by TEXT NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);

-- Names are copied in, so the list still makes sense after someone is removed. Never holds booking details or codes.
CREATE TABLE activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  who TEXT NOT NULL,
  what TEXT NOT NULL
);
