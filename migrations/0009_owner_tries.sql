-- Wrong setup passwords, counted by network address for an hour. `who` is a keyed hash, so no address is stored.
CREATE TABLE owner_tries (
  who TEXT PRIMARY KEY,
  tries INTEGER NOT NULL,
  since INTEGER NOT NULL
);
