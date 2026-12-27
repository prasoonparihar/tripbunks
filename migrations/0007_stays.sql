-- Anyone approved can add a place to stay, and votes know when it has changed since.

ALTER TABLE stays ADD COLUMN added_by TEXT REFERENCES members (id) ON DELETE SET NULL;
-- Who saw the listed price, on checked_on.
ALTER TABLE stays ADD COLUMN checked_by TEXT REFERENCES members (id) ON DELETE SET NULL;
-- 1 when an admin has taken it off the list. Its votes are kept.
ALTER TABLE stays ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
-- New with every save, so two people editing can't overwrite each other.
ALTER TABLE stays ADD COLUMN revision TEXT NOT NULL DEFAULT '';
-- Goes up when the price, the beds or the link change. A vote remembers the number it was made at.
ALTER TABLE stays ADD COLUMN changes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE votes ADD COLUMN changes_seen INTEGER NOT NULL DEFAULT 0;
