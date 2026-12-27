-- The checklist belongs to the trip, and money can be in any currency.

CREATE TABLE ticks (
  member_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  -- An id from the checklist in the trip's plan.
  item TEXT NOT NULL,
  PRIMARY KEY (member_id, item)
);
INSERT INTO ticks SELECT member_id, 'passport' FROM prefs WHERE passport = 1;
INSERT INTO ticks SELECT member_id, 'visa' FROM prefs WHERE visa = 1;
INSERT INTO ticks SELECT member_id, 'group-journey' FROM prefs WHERE phuket_flight = 1;
INSERT INTO ticks SELECT member_id, 'arrival-card' FROM prefs WHERE arrival_card = 1;
ALTER TABLE prefs DROP COLUMN passport;
ALTER TABLE prefs DROP COLUMN visa;
ALTER TABLE prefs DROP COLUMN phuket_flight;
ALTER TABLE prefs DROP COLUMN arrival_card;

-- Goes up with every change to the plan, so two admins can't overwrite each other.
ALTER TABLE trips ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

-- One rate for each pair of currencies in use. Billionths instead of ten-thousandths.
INSERT INTO settings (key, value)
  SELECT 'rate:THB:INR', json_object('from', 'THB', 'to', 'INR', 'e9', json_extract(value, '$.inrPerThbE4') * 100000, 'date', json_extract(value, '$.date'), 'fetchedAt', json_extract(value, '$.fetchedAt'))
  FROM settings WHERE key = 'rate';
DELETE FROM settings WHERE key = 'rate';
