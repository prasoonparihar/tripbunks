-- What everyone needs once a stay is booked. Sent only to people who have signed in, and the organiser.
ALTER TABLE stops ADD COLUMN paid_paise INTEGER;  -- the real total, in rupees x 100
ALTER TABLE stops ADD COLUMN join_url TEXT;       -- the booking site's invitation for guests
ALTER TABLE stops ADD COLUMN address TEXT;        -- the exact address, or a map link
ALTER TABLE stops ADD COLUMN check_in TEXT;
ALTER TABLE stops ADD COLUMN check_out TEXT;
ALTER TABLE stops ADD COLUMN house_note TEXT;
