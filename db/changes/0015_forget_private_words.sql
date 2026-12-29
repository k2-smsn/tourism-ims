-- WORDS THAT ARE DELETED AFTER A TRIP
-- People write anything into a note or a reason, such as an illness. The trip stays, and these are empty some time after it.
ALTER TABLE change_requests ALTER COLUMN reason DROP NOT NULL;
ALTER TABLE quotations ALTER COLUMN wishes DROP NOT NULL;

-- A declined quotation has no trip that ends, so it counts from the day of the answer. One that is already declined counts
-- from the day of this change.
ALTER TABLE quotations ADD COLUMN declined_at timestamptz;
UPDATE quotations SET declined_at = now() WHERE status = 'declined';
ALTER TABLE quotations ADD CHECK ((status = 'declined') = (declined_at IS NOT NULL));

-- The daily search looks only at rows that still have something to delete.
CREATE INDEX bookings_with_note ON bookings (id) WHERE note IS NOT NULL;
CREATE INDEX change_requests_with_reason ON change_requests (booking_id) WHERE reason IS NOT NULL;
CREATE INDEX quotations_with_words ON quotations (id) WHERE wishes IS NOT NULL OR decline_reason IS NOT NULL;
