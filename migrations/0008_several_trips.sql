-- A site can hold several trips, which can be archived, or deleted with a week to undo it.

ALTER TABLE trips ADD COLUMN archived_at INTEGER;
-- Set when an admin deletes the trip. A week later everything in it is erased.
ALTER TABLE trips ADD COLUMN deleted_at INTEGER;
-- 1 if GROUP_CODE opened it before it was deleted, so undoing that can put it back.
ALTER TABLE trips ADD COLUMN was_first INTEGER NOT NULL DEFAULT 0;
-- Wrong PINs in a row on any trip. Without it, each extra trip would allow more guesses.
ALTER TABLE profiles ADD COLUMN pin_fails INTEGER NOT NULL DEFAULT 0;
