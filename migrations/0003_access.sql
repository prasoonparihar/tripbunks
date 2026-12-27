-- Approval, PIN reset codes and growing lockouts. Only adds columns, so existing answers are untouched.

-- People who add themselves wait for the organiser. The default approves everyone already here.
ALTER TABLE people ADD COLUMN approved INTEGER NOT NULL DEFAULT 1;

-- How many times in a row wrong PINs have locked this name. Back to 0 on a correct PIN.
ALTER TABLE people ADD COLUMN lock_level INTEGER NOT NULL DEFAULT 0;

-- The one-time code for choosing a new PIN, as a keyed hash. While it is set, the name stays taken.
ALTER TABLE people ADD COLUMN reset_mac TEXT;
ALTER TABLE people ADD COLUMN reset_expires INTEGER;
ALTER TABLE people ADD COLUMN reset_fails INTEGER NOT NULL DEFAULT 0;
